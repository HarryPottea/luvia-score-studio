// Immutable source-domain edits. No synthesis plan mutation or accumulating audio edits.
import {validateAnalysis,scoreTimeMap,midiFromHz} from './vocal-analysis.js';
export const TUNING_VERSION='world-source-tune-v1';
export const NEUTRAL=Object.freeze({center:0,modulation:100,drift:100,formant:0,gain:0,transition:20,curve:[]});
const fail=()=>{throw Error('튜닝 값 또는 범위 오류');};
const limits={center:[-300,300],modulation:[0,200],drift:[0,200],formant:[-3,3],gain:[-12,6],transition:[5,80]};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const round=x=>Math.round(x*100)/100;
export function normalizeEdit(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='dspRange'&&!Object.hasOwn(NEUTRAL,k)))fail();
 const {dspRange,...params}=input,e={...NEUTRAL,...params};for(const [k,[lo,hi]] of Object.entries(limits)){if(!Number.isFinite(e[k])||e[k]<lo||e[k]>hi)fail();e[k]=round(e[k]);}
 if(!Array.isArray(e.curve)||e.curve.length>64)fail();let last=-1;
 e.curve=e.curve.map(p=>{if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<0||p[0]>1||p[0]<=last||Math.abs(p[1])>300)fail();last=p[0];return [p[0],round(p[1])];});
 if(dspRange!==null&&dspRange!==undefined){
  if(!Array.isArray(dspRange)||dspRange.length!==2||(!Number.isInteger(dspRange[0])||!Number.isInteger(dspRange[1]))||dspRange[0]<0||dspRange[1]>100||dspRange[1]-dspRange[0]<5)fail();
  if(dspRange[0]!==0||dspRange[1]!==100)e.dspRange=[...dspRange];
 }
 return e;
}
export const hasTuningSignal=e=>e.center!==0||e.modulation!==100||e.drift!==100||e.formant!==0||e.gain!==0||e.curve.some(p=>p[1]!==0);
export const isNeutral=e=>!hasTuningSignal(e)&&!e.dspRange;
export function normalizeEdits(edits,count){
 if(!Array.isArray(edits)||edits.length>Math.min(count,512))fail();const seen=new Set(),out=[];
 for(const x of edits){if(!x||Object.keys(x).sort().join(',')!=='edit,index'||!Number.isInteger(x.index)||x.index<0||x.index>=count||seen.has(x.index))fail();seen.add(x.index);const edit=normalizeEdit(x.edit);if(!isNeutral(edit))out.push({index:x.index,edit});}
 return out.sort((a,b)=>a.index-b.index);
}
export function createTuningHistory(count){
 let current=[],past=[],future=[];const clone=x=>JSON.parse(JSON.stringify(x));
 return {get value(){return clone(current);},snapshot:()=>clone({current,past,future}),restore(h){if(!h||!Array.isArray(h.past)||!Array.isArray(h.future)||h.past.length+h.future.length>100)fail();const c=normalizeEdits(h.current,count),p=h.past.map(x=>normalizeEdits(x,count)),f=h.future.map(x=>normalizeEdits(x,count));current=c;past=p;future=f;},get canUndo(){return past.length>0;},get canRedo(){return future.length>0;},
 commit(edits){const n=normalizeEdits(edits,count);if(JSON.stringify(n)===JSON.stringify(current))return false;past.push(current);if(past.length>100)past.shift();current=n;future=[];return true;},
 undo(){if(!past.length)return false;future.push(current);current=past.pop();return true;},redo(){if(!future.length)return false;past.push(current);current=future.pop();return true;}};
}
export function replaceEdits(current,indices,patch,count){
 const map=new Map(current.map(x=>[x.index,x.edit]));for(const i of indices)map.set(i,normalizeEdit({...NEUTRAL,...map.get(i),...patch}));return normalizeEdits([...map].map(([index,edit])=>({index,edit})),count);
}
export function curveValue(curve,u){
 if(!curve.length)return 0;
 if(u<=curve[0][0])return curve[0][1];if(u>=curve.at(-1)[0])return curve.at(-1)[1];
 let i=1;while(curve[i][0]<u)i++;const [x,y]=curve[i-1],[b,c]=curve[i];return y+(c-y)*(u-x)/(b-x);
}
export function buildControls(analysis,plan,edits){
 validateAnalysis(analysis);const clock=scoreTimeMap(plan),canonical=normalizeEdits(edits,plan.notes.length);
 // frame row: cents, formant semitones, gain dB, DSP envelope, gain envelope
 const controls=new Float32Array(analysis.frames.length*5);const windows=[];
 for(const {index,edit:e} of canonical){
  if(!hasTuningSignal(e))continue;
  const n=plan.notes[index],start=clock.tickToSeconds(n.position),end=clock.tickToSeconds(n.position+n.duration);
  const lo=Math.max(0,Math.ceil(start*100-1e-8)),hi=Math.min(analysis.frames.length,Math.ceil(end*100-1e-8)),voiced=[];
  const [from,to]=e.dspRange??[0,100],dspStart=start+(end-start)*from/100,dspEnd=start+(end-start)*to/100;
  const dspLo=Math.max(lo,Math.ceil(dspStart*100-1e-8)),dspHi=Math.min(hi,Math.ceil(dspEnd*100-1e-8));
  const dsp=e.center!==0||e.modulation!==100||e.drift!==100||e.formant!==0||e.curve.some(p=>p[1]!==0);
  for(let i=dspLo;i<dspHi;i++)if(analysis.frames[i][0])voiced.push({i,c:100*midiFromHz(analysis.frames[i][0])});
  if(e.dspRange&&dsp&&dspHi-dspLo<5)throw Error('보정 구간이 너무 짧습니다. 범위를 넓혀 주세요.');
  if(dsp&&voiced.length<5)throw Error('유성음이 부족한 음표는 피치·포먼트 튜닝을 할 수 없습니다.');
  // A monophonic score note can contain octave-like F0 detection jumps.
  // Keep the original observation, fit only the dominant pitch region and
  // bypass uncertain frames rather than silently forcing a large correction.
  const ordered=voiced.map(v=>v.c).sort((a,b)=>a-b),mid=ordered.length>>1;
  const median=ordered.length%2?ordered[mid]:(ordered[mid-1]+ordered[mid])/2;
  const reliable=dsp?voiced.filter(v=>Math.abs(v.c-median)<=400):voiced;
  if(dsp&&(reliable.length<5||reliable.length<voiced.length*.6))throw Error('신뢰 가능한 유성음이 부족하여 튜닝할 수 없습니다.');
  const accepted=new Set(reliable.map(v=>v.i)),excluded=new Set(voiced.filter(v=>!accepted.has(v.i)).map(v=>v.i));
  const meanT=reliable.reduce((s,v)=>s+v.i,0)/Math.max(1,reliable.length),meanC=reliable.reduce((s,v)=>s+v.c,0)/Math.max(1,reliable.length);
  const denom=reliable.reduce((s,v)=>s+(v.i-meanT)**2,0),slope=denom?reliable.reduce((s,v)=>s+(v.i-meanT)*(v.c-meanC),0)/denom:0;
  if(hi-lo<3)throw Error('튜닝에 필요한 최소 분석 프레임이 부족합니다.');
  const fade=Math.min(e.transition/1000,(end-start)/2),dspFade=Math.min(fade,(dspEnd-dspStart)/2);
  for(let i=lo;i<hi;i++){
   const t=i/100,u=clamp((t-start)/(end-start),0,1),env=clamp(Math.min(t-start,end-t,(i-lo)/100,(hi-1-i)/100)/fade,0,1);
   if((e.dspRange&&(i<dspLo||i>=dspHi))||excluded.has(i)){controls.set([0,0,e.gain,0,e.gain?env:0],i*5);continue;}
   let shift=e.center+curveValue(e.curve,u);
   if(accepted.has(i)){const c=100*midiFromHz(analysis.frames[i][0]),trend=slope*(i-meanT),residual=c-meanC-trend;shift+=(e.drift/100-1)*trend+(e.modulation/100-1)*residual;}
   if(!Number.isFinite(shift)||Math.abs(shift)>600)throw Error('피치 변화가 안전 범위 ±600 cents를 초과합니다.');
   // Put a zero-gain frame INSIDE each manual boundary, so the offline
   // adjacent-frame interpolation never wets the protected PCM outside.
   const dspEnv=e.dspRange?clamp(Math.min(t-dspStart,dspEnd-t,(i-dspLo)/100,(dspHi-1-i)/100)/dspFade,0,1):env;
   controls.set([shift,e.formant,e.gain,dsp?dspEnv:0,e.gain?env:0],i*5);
  }
  windows.push({index,start,end,voiced:voiced.length,excludedVoiced:excluded.size});
 }
 return {controls,windows,edits:canonical};
}
export function encodeTuneRequest(bytes,sourceSha256,plan,edits){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength>120*1024*1024||!(/^[a-f0-9]{64}$/).test(sourceSha256))fail();
 const canonical=normalizeEdits(edits,plan.notes.length),head=new TextEncoder().encode(JSON.stringify({version:TUNING_VERSION,sourceSha256,plan,edits:canonical}));
 if(head.length>2*1024*1024)fail();const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,head.length,true);
 return new Blob([prefix,head,bytes],{type:'application/octet-stream'});
}

// The active tool edits one independent parameter. Freeze its unit and
// scale for the whole gesture, and reuse the same patch for preview/commit.
export function pitchDragDelta(mode,midi,precise=false){
 if(!Number.isFinite(midi)||!['center','drift','modulation'].includes(mode))return 0;
 const scale=mode==='center'?100:50,step=precise?1:mode==='center'?10:5;
 return Math.round(midi*scale/step)*step;
}
export function pitchDragEdits(current,indices,mode,delta,count){
 if(!['center','drift','modulation'].includes(mode)||!Number.isFinite(delta))fail();
 const [lo,hi]=limits[mode];
 let next=current;
 for(const i of indices){
  const old=next.find(x=>x.index===i)?.edit?.[mode]??NEUTRAL[mode];
  next=replaceEdits(next,[i],{[mode]:clamp(old+delta,lo,hi)},count);
 }
 return next;
}

// Preserve the established browser curve semantics while the approved
// professional Desktop editor treats the pen as an additive layer.
export function pitchPenPatch(curve,preserveExpression=false){
 return preserveExpression?{curve}:{center:0,modulation:100,drift:100,curve};
}
