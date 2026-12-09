// Bounded display-only envelope. Peak samples are already normalized by the
// analysis validator; this function must never alter pitch or edit geometry.
export function noteEnvelope(frames,start,end,bins){
 const count=Math.min(32,Math.max(0,Math.floor(bins)));
 if(!Number.isFinite(count)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||count<3||!frames?.length)return [];
 const first=Math.max(0,Math.floor(start*100)),last=Math.min(frames.length,Math.ceil(end*100));
 if(last<=first)return [];
 const amplitudes=Array.from({length:count},(_,i)=>{
  const lo=first+Math.floor((last-first)*i/count),hi=first+Math.floor((last-first)*(i+1)/count);
  let amp=0;
  for(let f=lo;f<Math.min(last,Math.max(lo+1,hi));f++){const frame=frames[f];if(frame)amp=Math.max(amp,Math.abs(frame[1])||0,Math.abs(frame[2])||0);}
  return Math.min(1,amp);
 });
 const max=Math.max(...amplitudes,.025);
 return amplitudes.map((a,i)=>(i===0||i===count-1?.20:.38+.61*Math.sqrt(a/max)));
}
