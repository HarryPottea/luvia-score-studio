// Experimental prepared-stream adapter; use the same source-domain pitch
// math and limits as offline tuning. This does not start an audio device.
import {buildControls} from './vocal-tuning.js';

export const MAX_LIVE_PITCH_FRAMES=128;

export function createLivePitchControls({analysis,plan,sourceSha256}){
 if(!analysis||analysis.sourceSha256!==sourceSha256)throw Error('실시간 피치 편집의 원본 불일치');
 // Snapshot caller-owned objects so a pending gesture cannot silently change
 // the source, tempo mapping, or note identities of an existing preview.
 const obs=structuredClone(analysis),score=structuredClone(plan);
 const initial=buildControls(obs,score,[]);
 const count=obs.frames.length;
 let controls=initial.controls,revision=0;
 return {
  get revision(){return revision;},
  update(nextRevision,edits){
   if(!Number.isSafeInteger(nextRevision)||nextRevision<=revision)return false;
   const next=buildControls(obs,score,edits); // rejected edits leave previous controls intact
   controls=next.controls;revision=nextRevision;return true;
  },
  window(start,length){
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<0||length<1||length>MAX_LIVE_PITCH_FRAMES||start+length>count)
    throw Error('실시간 피치 프레임 범위 오류');
   const cents=new Float32Array(length),wet=new Float32Array(length),formants=new Float32Array(length),gains=new Float32Array(length);
   for(let i=0;i<length;++i){
    const j=start+i,p=j*5;
    // Unvoiced and rejected F0 never take the vocoded preview path.
    wet[i]=obs.frames[j][0]>0?controls[p+3]:0;
    if(wet[i]>0){cents[i]=controls[p];formants[i]=controls[p+1];}
    gains[i]=controls[p+2]*controls[p+4];
   }
   return {sourceSha256,revision,start,cents,wet,formants,gains};
  }
 };
}
