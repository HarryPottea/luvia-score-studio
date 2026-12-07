import {applyVocalRegister} from './vocal-register.js';
// Stage 3. Bounded, sequential, independent vocal rendering and common-clock mixing.
import {buildVocalPlan,buildUstx,STYLES,secondsAt} from './vocal-core.js';
import {timelineFor,readPcmWav,encodePcm16,renderIdentity,tempoMidi} from './vocal-workflow.js';
export const MAX_TRACKS=8, MAX_BYTES=256*1024*1024, RATE=44100;
const fail=m=>{throw Error(m);};
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const caps={power:'tenc',breath:'brec',expression:'pexp',vibrato:'vibrato'};
export function compatibleStyle(model,preset){
 if(!Object.hasOwn(STYLES,preset))fail('가창 스타일 오류');
 return Object.fromEntries(Object.keys(caps).map(k=>[k,model.expressions?.includes(caps[k])?STYLES[preset][k]:STYLES.neutral[k]]));
}
export function prepareEnsemble(doc,assignments,models,range,{register=true}={}){
 if(!Array.isArray(assignments)||!assignments.length||assignments.length>MAX_TRACKS)fail('보컬 트랙 1~8개를 지정하세요.');
 const ids=new Set();
 const rows=assignments.map(a=>{
  if(typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,40}$/.test(a.id)||ids.has(a.id))fail('트랙 ID 오류');ids.add(a.id);
  const model=models.find(m=>m.id===a.modelId);if(!model)fail((a.name||a.id)+': 설치된 보컬을 지정하세요.');
  if(typeof a.name!=='string'||!a.name.trim()||a.name.length>80)fail('캐릭터/트랙 이름을 확인하세요.');
  if(!finite(a.gain,0,1)||!finite(a.pan,-1,1)||typeof a.mute!=='boolean'||typeof a.solo!=='boolean')fail('믹서 설정 오류');
  const style=compatibleStyle(model,a.preset);
  let plan;try{plan=buildVocalPlan(doc,{...a.lane,...range,lyricVerse:a.verse,chordMode:a.chordMode,missingLyric:a.missingLyric});}catch(e){fail(a.name+': '+e.message);}
  if(register)plan=applyVocalRegister(plan,model,a.register??'0');
  buildUstx(plan,model,style);timelineFor(plan);
  return {id:a.id,name:a.name.trim(),lane:a.lane,model,style,plan,key:renderIdentity({plan,model,style}),gain:a.gain,pan:a.pan,mute:a.mute,solo:a.solo};
 });
 const first=JSON.stringify(timelineFor(rows[0].plan));
 if(rows.some(r=>JSON.stringify(timelineFor(r.plan))!==first))fail('보컬 트랙의 시간축이 일치하지 않습니다.');
 return rows;
}
export function ensembleIdentity(rows){return JSON.stringify(rows.map(r=>[r.id,r.name,r.key,r.gain,r.pan,r.mute,r.solo,r.model.credit,r.model.termsUrl]));}
export function audioIdentity(rows){return JSON.stringify(rows.map(r=>[r.id,r.key]));}
export function verifyClip(bytes,plan){
 const v=readPcmWav(bytes),t=timelineFor(plan);
 if(v.seconds+.01<t.clipSeconds||v.seconds>t.clipSeconds+10.01)fail('트랙 WAV 시간축 오류');
 let audible=false;
 for(let f=0;f<v.frames;f++)for(let c=0;c<v.channels;c++)if(Math.abs(v.sample(f,c))>0.00001)audible=true;
 if(!audible)fail('트랙 WAV 무음');
 return v;
}
export class ClipCache{
 constructor(limit=MAX_BYTES){this.limit=limit;this.size=0;this.items=new Map();}
 get(key){const b=this.items.get(key);if(b){this.items.delete(key);this.items.set(key,b);}return b;}
 set(key,b){
  if(!(b instanceof Uint8Array)||b.byteLength>this.limit)fail('보컬 캐시 한도 초과');
  if(this.items.has(key)){this.size-=this.items.get(key).byteLength;this.items.delete(key);}
  while((this.size+b.byteLength>this.limit||this.items.size>=64)&&this.items.size){const k=this.items.keys().next().value;this.size-=this.items.get(k).byteLength;this.items.delete(k);}
  this.items.set(key,b);this.size+=b.byteLength;
 }
 clear(){this.items.clear();this.size=0;}
}
// Cancellation is cooperative: never pretend that a running native request was killed.
// On error/cancel no ensemble result is returned; verified earlier clips may be reused.
export async function renderEnsemble(rows,{cache,render,shouldStop=()=>false,isCurrent=()=>true,onProgress=()=>{}}){
 if(!rows.length||rows.length>MAX_TRACKS)fail('트랙 수 오류');
 const output=[];let total=0;
 const guard=()=>{if(!isCurrent())fail('악보 또는 보컬 설정 변경으로 작업을 중단했습니다.');if(shouldStop())fail('가창 대기열을 중단했습니다.');};
 for(let i=0;i<rows.length;i++){
  guard();const row=rows[i];let bytes=cache.get(row.key),reused=!!bytes;
  onProgress({index:i,total:rows.length,id:row.id,state:reused?'cached':'rendering'});
  if(!bytes){try{bytes=await render(row);verifyClip(bytes,row.plan);}catch(e){onProgress({index:i,total:rows.length,id:row.id,state:'failed'});fail(row.name+': '+e.message);}if(!isCurrent())fail('악보 변경으로 생성 결과를 폐기했습니다.');cache.set(row.key,bytes);}
  guard();total+=bytes.byteLength;if(total>MAX_BYTES)fail('총 보컬 데이터 256 MiB 한도');
  output.push({...row,bytes});onProgress({index:i,total:rows.length,id:row.id,state:reused?'cached':'ready'});
 }
 guard();return output;
}
function sampleAt(v,frame,c){const p=frame*v.rate/RATE,i=Math.floor(p),f=p-i;return v.sample(i,c)*(1-f)+v.sample(i+1,c)*f;}
export function ensembleAudio(rows,{exportStems=false,backing=null,exportBacking=false}={}){
 if(!Array.isArray(rows)||!rows.length||rows.length>MAX_TRACKS)fail('트랙 수 오류');
 const t=timelineFor(rows[0].plan),clock=JSON.stringify(t);let raw=0;
 const clips=rows.map(r=>{
  if(JSON.stringify(timelineFor(r.plan))!==clock||!finite(r.gain,0,1)||!finite(r.pan,-1,1))fail('공통 시간축 또는 믹서 오류');
  raw+=r.bytes.byteLength;if(raw>MAX_BYTES)fail('총 보컬 데이터 한도');
  return {...r,pcm:verifyClip(r.bytes,r.plan)};
 });
 const offsetFrames=exportStems?Math.round(t.offsetSeconds*RATE):0;
 const clipFrames=Math.max(Math.round(t.clipSeconds*RATE),...clips.map(r=>Math.round(r.pcm.seconds*RATE)));
 const frames=exportStems?Math.max(Math.round(t.totalSeconds*RATE),offsetFrames+clipFrames):clipFrames;
 const size=44+frames*4+ (exportStems?clips.reduce((s,r)=>s+44+frames*r.pcm.channels*2,0):0)+(exportStems&&exportBacking&&backing?44+frames*4:0);
 if(size>MAX_BYTES)fail('출력 패키지 256 MiB 한도 · 짧은 구간을 선택하세요.');
 const solo=clips.some(r=>r.solo&&!r.mute),active=clips.filter(r=>!r.mute&&(!solo||r.solo));
 const gains=active.map(r=>[r.gain*Math.cos((r.pan+1)*Math.PI/4)*Math.SQRT2,r.gain*Math.sin((r.pan+1)*Math.PI/4)*Math.SQRT2]);
 let b=null;if(backing&&(!exportStems||exportBacking)){if(!finite(backing.offset,-600,600)||!finite(backing.gain,0,1)||!finite(backing.vocalGain,0,1))fail('반주 설정 오류');b=readPcmWav(backing.bytes);}
 const source=(f,c)=>{
  const i=f-offsetFrames;
  let sum=0;if(i>=0&&i<clipFrames)for(let k=0;k<active.length;k++)sum+=sampleAt(active[k].pcm,i,c)*gains[k][c];
  if(b){const p=(t.offsetSeconds-backing.offset)*RATE+i;sum=sum*backing.vocalGain+backing.gain*sampleAt(b,p,c);}
  return sum;
 };
 let peak=1;for(let f=0;f<frames;f++)for(let c=0;c<2;c++)peak=Math.max(peak,Math.abs(source(f,c)));
 const mix=encodePcm16({rate:RATE,channels:2,frames,sample:(f,c)=>source(f,c)/peak});
 const stems=exportStems?clips.map(r=>({id:r.id,wav:encodePcm16({rate:RATE,channels:r.pcm.channels,frames,sample:(f,c)=>f<offsetFrames?0:sampleAt(r.pcm,f-offsetFrames,c)}),channels:r.pcm.channels})):[],midi=exportStems?tempoMidi(rows[0].plan):null;
 const backingStem=exportStems&&b?encodePcm16({rate:RATE,channels:2,frames,sample:(f,c)=>sampleAt(b,f-backing.offset*RATE,c)}):null;
 return {mix,stems,midi,frames,rate:RATE,offsetFrames,peakReduction:1/peak,timeline:t,activeIds:active.map(r=>r.id),...(backingStem?{backingStem,backingOffset:backing.offset,backingGain:backing.gain,vocalGain:backing.vocalGain}:{})};
}
export function ensembleManifest(rows,audio){
 return {schema:'jwoo-ensemble-v1',timeline:{...audio.timeline,ppq:480,startMeasure:rows[0].plan.startMeasure,endMeasure:rows[0].plan.startMeasure+rows[0].plan.measures.length-1},audio:{sampleRate:audio.rate,frames:audio.frames,offsetFrames:audio.offsetFrames,bitDepth:16,origin:'score-start',mix:'00-Ensemble-mix.wav',peakReduction:audio.peakReduction,activeIds:audio.activeIds,...(audio.backingStem?{backing:{file:'stems/00-Backing.wav',offsetSeconds:audio.backingOffset,gain:audio.backingGain,vocalGain:audio.vocalGain}}:{})},tracks:rows.map((r,i)=>({id:r.id,name:r.name,lane:r.lane,modelId:r.model.id,credit:r.model.credit,termsUrl:r.model.termsUrl,...(r.model.usageScope?{usageScope:r.model.usageScope}:{}),style:r.style,noteEdits:r.plan.notes.flatMap((n,index)=>n.edit?[{index,sourceLyric:n.lyric,edit:n.edit}]:[]),gain:r.gain,pan:r.pan,mute:r.mute,solo:r.solo,stem:'stems/'+String(i+1).padStart(2,'0')+'-Vocal.wav',channels:audio.stems[i].channels})),notes:['Dry stems exclude pan, gain, mute and solo; mix reflects mixer settings.','All stems and mix start at score origin and have the same sample rate and frame count.',audio.backingStem?'Confirmed backing dry stem and mix use the same score origin. No audition or Logic device verification.':'Backing is not exported. No audition or Logic device verification.']};
}
