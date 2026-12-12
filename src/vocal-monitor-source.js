// Deterministic one-time PCM conversion for the opt-in live monitor. Source
// bytes, canonical acoustic observations, project and offline export stay
// at the original rate. Neither preparation nor conversion runs in render().
export const MONITOR_RATE=48000;
const radius=16,phases=256;
const sinc=x=>Math.abs(x)<1e-14?1:Math.sin(Math.PI*x)/(Math.PI*x);
function checkMonitorSource(wav){
 if(!wav||wav.format!==1||wav.channels!==1||wav.bits!==16||!Number.isInteger(wav.rate)||
    wav.rate<16000||wav.rate>96000||wav.rate%100||!Number.isInteger(wav.frames)||
    wav.frames<wav.rate/2||wav.frames>wav.rate*610)throw Error('Unsupported live preview source');
}
export function monitorFrameCount(wav){
 checkMonitorSource(wav);
 if(wav.frames>wav.rate*30)throw Error('Unsupported live preview source');
 return Math.ceil(wav.frames*MONITOR_RATE/wav.rate);
}
// For a long song only the explicitly invoked local monitor prepares a
// short window. Keep the start on the global 10ms analysis grid.
export function monitorPreviewWindow(wav,cursor=0,playback=null){
 checkMonitorSource(wav);
 if(!Number.isFinite(cursor))throw Error('Invalid live preview cursor');
 if(wav.frames<=30*wav.rate)return {first:0,last:wav.frames,partial:false};
 if(playback){
  const {start,end}=playback,hop=wav.rate/100;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>wav.seconds+1e-6||end-start<.05||end-start>30)throw Error('실시간 반복 구간 오류');
  const first=Math.min(Math.floor(start*wav.rate/hop)*hop,Math.max(0,Math.floor((wav.frames-wav.rate/2)/hop)*hop));
  const last=Math.min(wav.frames,Math.max(first+wav.rate/2,Math.ceil(end*wav.rate)));
  if(last-first>30*wav.rate)throw Error('실시간 구간과 분석 경계가 30초를 초과합니다.');
  return {first,last,partial:true};
 }
 const hop=wav.rate/100,length=12*wav.rate,requested=Math.max(0,Math.min(wav.frames-1,Math.floor(cursor*wav.rate)));
 const first=Math.min(Math.ceil((wav.frames-length)/hop)*hop,Math.floor(Math.max(0,requested-wav.rate/2)/hop)*hop);
 return {first,last:Math.min(wav.frames,first+length),partial:true};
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
