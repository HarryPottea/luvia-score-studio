// All nonterminal window boundaries share the 10ms analysis grid and
// 128-sample render lattice (40ms at 48kHz). Two overlapping slots only.
export const LONG_WINDOW_SECONDS=12, LONG_STEP_SECONDS=10, LONG_CONTEXT_SECONDS=.48;
export function longPreviewWindow(wav,cursor=0,previous=null){
 const rate=wav.rate,hop=rate/25,step=rate*LONG_STEP_SECONDS,window=rate*LONG_WINDOW_SECONDS,context=Math.round(rate*LONG_CONTEXT_SECONDS);
 if(!Number.isInteger(hop)||wav.frames<=rate*30||!Number.isFinite(cursor))throw Error('Invalid continuous preview source');
 const first=previous?previous.cut-context:Math.min(Math.floor(Math.max(0,Math.floor(cursor*rate)-context)/hop)*hop,Math.ceil((wav.frames-window)/hop)*hop);
 const last=Math.min(wav.frames,first+window),cut=last===wav.frames?last:first+step;
 if(previous&&(previous.cut>=wav.frames||first<0||cut<=previous.cut))throw Error('Invalid next preview window');
 const start=previous?previous.cut:Math.min(first+Math.floor((cut-first-1)/hop)*hop,Math.max(first,Math.floor(Math.max(0,cursor)*rate/hop)*hop));
 return {first,last,cut,start,partial:true,offset:Math.round(first*48000/rate),begin:Math.round((start-first)*48000/rate),end:Math.ceil((cut-first)*48000/rate)};
}
