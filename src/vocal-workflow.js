// Stage 2: pure score-origin audio alignment and tempo export. No network or DOM.
import {secondsAt,validatePlan} from './vocal-core.js';
const MAX=160*1024*1024;
const fail=m=>{throw Error(m);};
export function timelineFor(plan){
 validatePlan(plan);
 const t=plan.timeline;
 if(!t||![t.startTick,t.endTick,t.totalTicks].every(Number.isSafeInteger)||t.startTick<0||t.endTick-t.startTick!==plan.duration||t.totalTicks<t.endTick||!Array.isArray(t.tempos)||!t.tempos.length||t.tempos[0].position!==0)fail('전체 악보 시간축 오류');
 let last=-1;
 for(const v of t.tempos){if(!Number.isSafeInteger(v.position)||v.position<=last||v.position>=t.totalTicks||!Number.isFinite(v.bpm)||v.bpm<20||v.bpm>400)fail('전체 템포 맵 오류');last=v.position;}
 const offset=secondsAt(t,t.startTick),end=secondsAt(t,t.endTick),total=secondsAt(t,t.totalTicks);
 if(Math.abs(end-offset-secondsAt(plan,plan.duration))>1e-7||total>600)fail('전체 악보 10분 한도 또는 시간축 불일치');
 return {...t,offsetSeconds:offset,endSeconds:end,totalSeconds:total,clipSeconds:end-offset};
}
export function readPcmWav(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<44||bytes.length>MAX)fail('WAV 파일 크기 오류 (최대 160 MiB)');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true),tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
 if(tag(0)!=='RIFF'||tag(8)!=='WAVE'||u32(4)!==bytes.length-8)fail('RIFF WAV 파일만 지원합니다.');
 let fmt=null,data=null;
 for(let i=12;i<bytes.length;){if(i+8>bytes.length)fail('잘린 WAV');const id=tag(i),n=u32(i+4),start=i+8,next=start+n+(n&1);if(next>bytes.length)fail('잘린 WAV');
 if(id==='fmt '){if(fmt||n<16)fail('WAV 형식 오류');let format=u16(start);const channels=u16(start+2),rate=u32(start+4),align=u16(start+12),bits=u16(start+14);
 if(format===65534){if(n<40||u16(start+16)<22||u16(start+18)!==bits)fail('지원하지 않는 확장 WAV');const guid=Array.from(bytes.subarray(start+24,start+40));if(guid.slice(2).join(',')!=='0,0,0,0,16,0,128,0,0,170,0,56,155,113')fail('지원하지 않는 WAV 코덱');format=u16(start+24);}
 fmt={format,channels,rate,align,bits};if(u32(start+8)!==rate*align)fail('WAV byte rate 오류');}
 if(id==='data'){if(data)fail('중복 WAV data');data={start,n};}i=next;}
 if(!fmt||!data||!data.n)fail('WAV 데이터 없음');
 const {format,channels,rate,align,bits}=fmt;
 if(![1,3].includes(format)||!(format===1?[8,16,24,32]:[32,64]).includes(bits)||![1,2].includes(channels)||rate<8000||rate>192000||align!==channels*bits/8||data.n%align)fail('PCM/float 모노·스테레오 WAV만 지원합니다.');
 const frames=data.n/align;if(frames/rate>610)fail('WAV 최대 10분 10초');
 const sample=(frame,channel=0)=>{if(frame<0||frame>=frames)return 0;const i=data.start+frame*align+Math.min(channel,channels-1)*(bits/8);let x;
 if(format===3)x=bits===32?d.getFloat32(i,true):d.getFloat64(i,true);
 else if(bits===8)x=(bytes[i]-128)/128;
 else if(bits===16)x=d.getInt16(i,true)/32768;
 else if(bits===24){const v=bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16;x=(v&0x800000?v-0x1000000:v)/8388608;}
 else x=d.getInt32(i,true)/2147483648;
 if(!Number.isFinite(x)||Math.abs(x)>16)fail('잘못된 WAV 샘플');return x;};
 return {...fmt,frames,seconds:frames/rate,sample};
}
export function encodePcm16({rate,channels,frames,sample}){
 if(!Number.isSafeInteger(frames)||frames<1||!Number.isInteger(rate)||rate<8000||rate>192000||![1,2].includes(channels)||frames/rate>610||44+frames*channels*2>MAX)fail('출력 WAV 용량 또는 시간 한도');
 const bytes=new Uint8Array(44+frames*channels*2),d=new DataView(bytes.buffer);
 const tag=(i,s)=>{for(let j=0;j<s.length;j++)bytes[i+j]=s.charCodeAt(j);};
 tag(0,'RIFF');d.setUint32(4,bytes.length-8,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,channels,true);d.setUint32(24,rate,true);d.setUint32(28,rate*channels*2,true);d.setUint16(32,channels*2,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,bytes.length-44,true);
 for(let f=0;f<frames;f++)for(let c=0;c<channels;c++){const x=sample(f,c);if(!Number.isFinite(x))fail('출력 샘플 오류');d.setInt16(44+(f*channels+c)*2,Math.max(-32768,Math.min(32767,Math.round(x*32768))),true);}
 return bytes;
}
export function alignedVocal(bytes,plan){
 const v=readPcmWav(bytes),t=timelineFor(plan),offsetFrames=Math.round(t.offsetSeconds*v.rate),frames=Math.max(Math.round(t.totalSeconds*v.rate),offsetFrames+v.frames);
 return {wav:encodePcm16({rate:v.rate,channels:v.channels,frames,sample:(f,c)=>v.sample(f-offsetFrames,c)}),rate:v.rate,channels:v.channels,frames,offsetFrames};
}
export function mixPreview(vocalBytes,backingBytes,plan,{backingOffset=0,vocalGain=0.8,backingGain=0.65}={}){
 const v=readPcmWav(vocalBytes),b=readPcmWav(backingBytes),t=timelineFor(plan);
 if(!Number.isFinite(backingOffset)||Math.abs(backingOffset)>600||![vocalGain,backingGain].every(x=>Number.isFinite(x)&&x>=0&&x<=1))fail('반주 시작 위치 또는 볼륨 오류');
 const offset=t.offsetSeconds-backingOffset;
 const start=offset*b.rate,step=b.rate/v.rate;
 const source=(f,c)=>{const p=start+f*step,lo=Math.floor(p),frac=p-lo;return vocalGain*v.sample(f,c)+backingGain*(b.sample(lo,c)*(1-frac)+b.sample(lo+1,c)*frac);};
 let peak=1;for(let f=0;f<v.frames;f++)for(let c=0;c<2;c++)peak=Math.max(peak,Math.abs(source(f,c)));
 return {wav:encodePcm16({rate:v.rate,channels:2,frames:v.frames,sample:(f,c)=>source(f,c)/peak}),peakReduction:1/peak};
}
function vlq(n){if(!Number.isSafeInteger(n)||n<0||n>0x0fffffff)fail('MIDI delta overflow');const a=[n&127];while((n=Math.floor(n/128)))a.unshift((n&127)|128);return a;}
export function tempoMidi(plan){
 const t=timelineFor(plan),events=[];let last=0;
 for(const x of t.tempos){const us=Math.round(60000000/x.bpm);events.push(...vlq(x.position-last),255,81,3,(us>>>16)&255,(us>>>8)&255,us&255);last=x.position;}
 events.push(...vlq(t.totalTicks-last),255,47,0);
 const bytes=new Uint8Array(22+events.length),d=new DataView(bytes.buffer);
 bytes.set([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107]);d.setUint32(18,events.length);bytes.set(events,22);return bytes;
}
export function renderIdentity({plan,model,style}){return JSON.stringify({plan,model:{id:model.id,phonemizer:model.phonemizer??'korean-legacy'},style});}
export function logicManifest(plan,model,style,aligned,backingInfo=null){
 const t=timelineFor(plan);
 return {schema:'jwoo-logic-guide-v1',vocal:{modelId:model.id,credit:model.credit,termsUrl:model.termsUrl,...(model.usageScope?{usageScope:model.usageScope}:{}),style,noteEdits:plan.notes.flatMap((n,index)=>n.edit?[{index,sourceLyric:n.lyric,edit:n.edit}]:[])},timeline:{...t,ppq:480,startMeasure:plan.startMeasure,endMeasure:plan.startMeasure+plan.measures.length-1},audio:{sampleRate:aligned.rate,channels:aligned.channels,bitDepth:16,frames:aligned.frames,offsetFrames:aligned.offsetFrames,origin:'score-start',file:'01-Vocal-from-score-start.wav'},backing:backingInfo,tempoFile:'02-Tempo-map.mid',tempoImport:'optional; do not overwrite the existing Logic tempo map without review',limitations:['Score origin, not Logic SMPTE/project offset. Pickup/bar numbering and meter must be checked in Logic.','No automatic backing time-stretch; backing must match current tempo map.','Audio sample alignment is computed; phoneme timing, audition and Logic device verification are not certified.']};
}
