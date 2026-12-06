// Pure shared analysis contract. 10ms grid, no interpolation over unvoiced frames.
import {validatePlan,secondsAt} from './vocal-core.js';
export const ANALYSIS_VERSION='world-dio-stonemask-10ms-v1';
export const MAX_ANALYSIS_FRAMES=61000;
export const midiFromHz=hz=>69+12*Math.log2(hz/440);
const median=a=>{if(!a.length)return null;const b=[...a].sort((a,b)=>a-b),i=b.length>>1;return b.length%2?b[i]:(b[i-1]+b[i])/2;};
export function validateAnalysis(a){
 if(!a||a.version!==ANALYSIS_VERSION||!(/^[a-f0-9]{64}$/).test(a.sourceSha256)||!Number.isInteger(a.rate)||a.rate<16000||a.rate>96000||a.rate%100||!Number.isSafeInteger(a.samples)||a.samples<1||a.samples>a.rate*610||a.hopMs!==10||!Array.isArray(a.frames)||a.frames.length!==Math.ceil(a.samples/(a.rate/100))||a.frames.length>MAX_ANALYSIS_FRAMES)throw Error('지원하지 않는 분석 응답');
 for(const row of a.frames){if(!Array.isArray(row)||row.length!==4||!row.every(Number.isFinite))throw Error('분석 프레임 오류');const [hz,lo,hi,rms]=row;if(hz!==0&&(hz<65||hz>1100)||lo< -1.00001||hi>1.00001||lo>hi||rms<0||rms>1.00001||rms>Math.max(Math.abs(lo),Math.abs(hi))+.00003)throw Error('분석 값 범위 오류');}
 return a;
}
export function scoreTimeMap(plan){
 validatePlan(plan);const points=[];let elapsed=0;
 for(let i=0;i<plan.tempos.length;i++){const t=plan.tempos[i];if(i){const prev=plan.tempos[i-1];elapsed+=(t.position-prev.position)*60/(prev.bpm*480);}points.push({tick:t.position,seconds:elapsed,bpm:t.bpm});}
 function find(value,key){let lo=0,hi=points.length;while(lo+1<hi){const m=(lo+hi)>>1;if(points[m][key]<=value)lo=m;else hi=m;}return points[lo];}
 return {tickToSeconds(tick){const p=find(tick,'tick');return p.seconds+(tick-p.tick)*60/(p.bpm*480);},secondsToTick(s){const p=find(s,'seconds');return p.tick+(s-p.seconds)*p.bpm*480/60;}};
}
export function mapAnalysisToScore(a,plan){
 validateAnalysis(a);const time=scoreTimeMap(plan),duration=a.samples/a.rate;
 const notes=plan.notes.map((n,index)=>{
  const scoreStart=time.tickToSeconds(n.position),scoreEnd=time.tickToSeconds(n.position+n.duration);
  const lo=Math.max(0,Math.ceil(scoreStart*100-1e-8)),hi=Math.min(a.frames.length,Math.ceil(scoreEnd*100-1e-8));
  const voiced=[];let peak=0,sum=0,first=null,last=null;
  for(let i=lo;i<hi;i++){const [hz,min,max,rms]=a.frames[i];peak=Math.max(peak,Math.abs(min),Math.abs(max));sum+=rms*rms;if(hz){voiced.push({i,cents:100*midiFromHz(hz)});if(first===null)first=i;last=i;}}
  const center=median(voiced.map(v=>v.cents)),coverage=voiced.length/Math.max(1,hi-lo),deviation=center===null?null:center-n.tone*100;
  // Least-squares drift and residual modulation proxy, not a vibrato detector.
  let drift=null,modulation=null;
  if(voiced.length>=5){const t0=voiced[0].i,t1=voiced.at(-1).i,span=t1-t0,meanT=voiced.reduce((s,v)=>s+v.i,0)/voiced.length,meanC=voiced.reduce((s,v)=>s+v.cents,0)/voiced.length;
   const denom=voiced.reduce((s,v)=>s+(v.i-meanT)**2,0),slope=denom?voiced.reduce((s,v)=>s+(v.i-meanT)*(v.cents-meanC),0)/denom:0;
   drift=slope*span;modulation=Math.sqrt(voiced.reduce((s,v)=>s+(v.cents-meanC-slope*(v.i-meanT))**2,0)/voiced.length);}
  return {index,lyric:n.edit?.lyric??n.lyric,tone:n.tone,scoreStart,scoreEnd,voicedStart:first===null?null:first/100,voicedEnd:last===null?null:Math.min(duration,(last+1)/100),centerCents:center,deviationCents:deviation,voicedCoverage:coverage,peak,rms:Math.sqrt(sum/Math.max(1,hi-lo)),driftCents:drift,modulationRmsCents:modulation,quality:coverage>=.65&&voiced.length>=5?'observed':coverage>0?'uncertain':'unvoiced'};
 });
 return {duration,scoreDuration:time.tickToSeconds(plan.duration),notes};
}
