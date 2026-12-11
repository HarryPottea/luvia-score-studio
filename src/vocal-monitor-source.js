// Deterministic one-time PCM conversion for the opt-in live monitor. Source
// bytes, canonical acoustic observations, project and offline export stay
// at the original rate. Neither preparation nor conversion runs in render().
export const MONITOR_RATE=48000;
const radius=16,phases=256;
const sinc=x=>Math.abs(x)<1e-14?1:Math.sin(Math.PI*x)/(Math.PI*x);
export function monitorFrameCount(wav){
 if(!wav||wav.format!==1||wav.channels!==1||wav.bits!==16||!Number.isInteger(wav.rate)||
    wav.rate<16000||wav.rate>96000||wav.rate%100||!Number.isInteger(wav.frames)||
    wav.frames<wav.rate/2||wav.frames>wav.rate*12)throw Error('Unsupported live preview source');
 return Math.ceil(wav.frames*MONITOR_RATE/wav.rate);
}
export function prepareMonitorPcm(wav){
 const count=monitorFrameCount(wav);
 if(wav.rate===MONITOR_RATE)return Float32Array.from({length:count},(_,i)=>wav.sample(i));
 const out=new Float32Array(count),step=wav.rate/MONITOR_RATE;
 // Low-pass only when decimating. The bounded fractional-phase banks use
 // a Hann-windowed sinc; we normalize taps again at the clip boundaries.
 const bandwidth=Math.min(1,MONITOR_RATE/wav.rate)*.94;
 const taps=2*radius, weights=new Float64Array((phases+1)*taps);
 for(let p=0;p<=phases;p++){
  const frac=p/phases;let sum=0;
  for(let k=0;k<taps;k++){
   const x=k-radius+1-frac,w=bandwidth*sinc(x*bandwidth)*(.5+.5*Math.cos(Math.PI*x/radius));
   weights[p*taps+k]=w;sum+=w;
  }
  for(let k=0;k<taps;k++)weights[p*taps+k]/=sum;
 }
 const pcm=Float32Array.from({length:wav.frames},(_,i)=>wav.sample(i));
 for(let i=0;i<count;i++){
  const t=i*step,lo=Math.floor(t),at=Math.round((t-lo)*phases)*taps,start=lo-radius+1;
  let v=0,sum=0;
  for(let k=Math.max(0,-start),end=Math.min(taps,pcm.length-start);k<end;k++){
   const w=weights[at+k];v+=pcm[start+k]*w;sum+=w;
  }
  out[i]=Math.max(-1,Math.min(1,v/sum));
 }
 return out;
}
