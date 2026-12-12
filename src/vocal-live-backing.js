// Candidate-only preview mixing: prepare backing PCM for the same source
// window, not an offline tuned vocal or a new WAV. Preserve stereo and the
// score-origin offset. Conservative headroom preserves the gain ratio.
import {readPcmWav,timelineFor} from './vocal-workflow.js';
export function prepareLiveBacking(bytes,plan,{backingOffset=0,vocalGain=.8,backingGain=.65,fixedHeadroom=false}={},start,samples){
 if(!Number.isFinite(start)||start<0||!Number.isSafeInteger(samples)||samples<1||samples>30*48000||
    !Number.isFinite(backingOffset)||Math.abs(backingOffset)>600||![vocalGain,backingGain].every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw Error('실시간 반주 범위 또는 볼륨 오류');
 const b=readPcmWav(bytes),offset=timelineFor(plan).offsetSeconds-backingOffset+start;
 const left=new Float32Array(samples),right=new Float32Array(samples);let peak=0;
 for(let i=0;i<samples;i++){
  const p=(offset+i/48000)*b.rate,lo=Math.floor(p),f=p-lo;
  left[i]=b.sample(lo,0)*(1-f)+b.sample(lo+1,0)*f;
  right[i]=b.sample(lo,1)*(1-f)+b.sample(lo+1,1)*f;
  peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
 }
 const scale=1/Math.max(1,vocalGain+(fixedHeadroom?1:peak)*backingGain);
 return {left,right,vocalGain:vocalGain*scale,backingGain:backingGain*scale};
}
