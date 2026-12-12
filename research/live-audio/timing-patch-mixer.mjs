// Apply only changed source/destination intervals. No allocation, synthesis,
// full-song buffers, or file encoding in the audio callback.
export function applyTimingPatches(out,first,count,patches){
 const last=first+count,fade=240;
 for(const p of patches){
  const a=Math.max(first,p.start),b=Math.min(last,p.end);
  for(let i=a;i<b;i++){
   const edge=p.manual?1:Math.min(1,(i-p.start)/fade,(p.end-1-i)/fade);
   out[i-first]*=1-edge;
  }
 }
 for(const p of patches){
  if(!p.clip)continue;
  const a=Math.max(first,p.at),b=Math.min(last,p.at+p.clip.length);
  for(let i=a;i<b;i++){
   const j=i-p.at,u=p.manual?1:Math.min(1,(j+1)/fade,(p.clip.length-j)/fade);
   out[i-first]=Math.max(-1,Math.min(1,out[i-first]*(1-u)+p.clip[j]*u));
  }
 }
}
export function validTimingPatches(patches,samples){
 if(!Array.isArray(patches)||patches.length>128)return false;
 let length=0;
 for(const p of patches){
  if(!p||![p.start,p.end,p.at].every(Number.isSafeInteger)||p.end<=p.start||typeof p.manual!=='boolean')return false;
  if(p.clip!==null&&(!(p.clip instanceof Float32Array)||!p.clip.length||p.clip.length>45*48000||p.at>=samples||p.at+p.clip.length<=0))return false;
  length+=p.clip?.length??0;
 }
 return length<=60*48000;
}
