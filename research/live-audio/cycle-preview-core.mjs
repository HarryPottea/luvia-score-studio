// Research only: bounded wavetable reconstruction from neighbouring vocal
// periods. The released editor still uses its normal WORLD paths.
export const RATE=48000,HOP=480;
const MIN_HZ=55,MAX_HZ=800,MIN_PCM=RATE/2,MAX_PCM=12*RATE;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const isVoice=h=>Number.isFinite(h)&&h>=MIN_HZ&&h<=MAX_HZ;

function nearestRising(pcm,center,radius,lo,hi){
 const first=Math.max(lo+1,Math.ceil(center-radius)),last=Math.min(hi-1,Math.floor(center+radius));
 let best=-1,distance=Infinity;
 for(let i=first;i<=last;i++){
  const a=pcm[i-1],b=pcm[i];
  if(a<=0&&b>0){const at=i-1-a/(b-a),d=Math.abs(at-center);if(d<distance){best=at;distance=d;}}
 }
 return best;
}

export function prepareCycles(pcm,frames){
 if(!(pcm instanceof Float32Array)||pcm.length<MIN_PCM||pcm.length>MAX_PCM||
    !pcm.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)||!Array.isArray(frames)||frames.length!==Math.ceil(pcm.length/HOP))
  throw Error('research source bounds');
 const marks=[],runs=[];
 let i=0;
 while(i<frames.length){
  if(!isVoice(frames[i]?.[0])){i++;continue;}
  const first=i++;while(i<frames.length&&isVoice(frames[i]?.[0]))i++;
  const lo=first*HOP,hi=Math.min(i*HOP,pcm.length);
  for(let seed=lo;seed<hi;){
   const base=marks.length,nominal=RATE/frames[Math.floor(seed/HOP)][0];
   let at=nearestRising(pcm,seed+nominal*.6,nominal*.6,seed,hi);
   if(at<0){seed+=HOP;continue;}
   const start=at;
   for(;;){
    marks.push(at);
    const hz=frames[Math.min(i-1,Math.max(first,Math.floor((at+HOP/4)/HOP)))][0],period=RATE/hz;
    const next=nearestRising(pcm,at+period,period*.30,Math.max(seed,Math.ceil(at+period*.58)),hi);
    if(next<0||next<=at){seed=Math.max(seed+1,Math.ceil(at+period*1.25));break;}
    at=next;
   }
   if(marks.length-base>=4)runs.push({first:base,last:marks.length-1,start,end:marks[marks.length-2]});
   else marks.length=base;
  }
 }
 return {pcm,marks:Float32Array.from(marks),runs,frames:frames.length};
}

// All signal preparation and control-array validation take place outside the
// audio callback. A render block only does bounded, allocation-free math.
export class CyclePreview {
 constructor(prepared){
  this.pcm=prepared.pcm;this.marks=prepared.marks;this.runs=prepared.runs;this.count=prepared.frames;
  this.position=0;this.runIndex=0;this.mark=0;this.phase=0;this.ratio=1;this.mix=0;
  this.revision=-1;this.ratios=null;this.wet=null;this.active=0;this.missing=0;this.tail=0;
 }
 update(revision,ratios,wet){
  if(!Number.isSafeInteger(revision)||revision<=this.revision||!(ratios instanceof Float32Array)||!(wet instanceof Float32Array)||
     ratios.length!==this.count||wet.length!==this.count||!ratios.every(v=>Number.isFinite(v)&&v>=.707&&v<=1.415)||
     !wet.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return false;
  const frame=Math.floor(this.position/HOP);
  // Undo or cancellation inside a voiced region can jump phase if we switch
  // to dry on one sample. Only a revision-induced transition gets this tail.
  this.tail=this.wet?.[frame]>0&&!wet[frame]?96:0;
  this.revision=revision;this.ratios=ratios;this.wet=wet;return true;
 }
 render(out){
  const start=this.position,stop=Math.min(start+out.length,this.pcm.length),pcm=this.pcm,marks=this.marks,runs=this.runs;
  let run=runs[this.runIndex],mark=this.mark,phase=this.phase,ratio=this.ratio,mix=this.mix,tail=this.tail;
  for(let p=start;p<stop;p++){
   while(run&&p>=run.end){run=runs[++this.runIndex];if(run)mark=run.first;mix=0;tail=0;}
   const frame=Math.floor(p/HOP),dry=pcm[p],amount=this.wet?.[frame]||0;
   if(!run||p<run.start||!run.end){if(amount>0)this.missing++;mix=0;tail=0;out[p-start]=dry;continue;}
   while(mark+1<run.last&&p>=marks[mark+1])mark++;
   const a=marks[mark],b=marks[mark+1],c=marks[mark+2],period=b-a,f=(p-a)/period;
   if(!amount&&!tail){out[p-start]=dry;phase=f;ratio=1;mix=0;continue;}
   const nextFrame=Math.min(frame+1,this.count-1),within=(p%HOP)/HOP;
   // Dry is exact outside eligible frames, including unvoiced consonants.
   const goal=amount?amount+(this.wet[nextFrame]-amount)*within:0;
   if(tail>0)tail--;
   mix+=clamp(goal-mix,-1/96,1/96);
   const target=amount?this.ratios[frame]+(this.ratios[nextFrame]-this.ratios[frame])*within:ratio;
   ratio+=clamp(target-ratio,-1/144,1/144);
   const u=a+phase*period,v=b+phase*(c-b),j=Math.floor(u),k=Math.floor(v);
   const wav1=pcm[j]+(pcm[j+1]-pcm[j])*(u-j),wav2=pcm[k]+(pcm[k+1]-pcm[k])*(v-k);
   const wet=wav1+(wav2-wav1)*f;
   out[p-start]=dry+(wet-dry)*mix;
   phase+=ratio/(period+(c-b-period)*f);if(phase>=1)phase-=Math.floor(phase);
   if(mix>.5)this.active++;
  }
  for(let n=stop-start;n<out.length;n++)out[n]=0;
  this.position=stop;this.mark=mark;this.phase=phase;this.ratio=ratio;this.mix=mix;this.tail=tail;
  return stop-start;
 }
}
