import {createWorldWasmRenderer} from './world-wasm-core.mjs';
import {applyTimingPatches,validTimingPatches} from './timing-patch-mixer.mjs';
class ResearchWorldWorklet extends AudioWorkletProcessor{
 constructor({processorOptions:{module}}){
  super();if(sampleRate!==48000)throw Error('WORLD fixture requires 48 kHz');
  this.engine=null;
  this.play=false;this.closed=false;this.reported=0;this.first=true;this.positionTag=0;
  this.lastOut=0;this.fadeFrom=0;this.fadeLeft=0;
  this.initialBlock=new Float32Array(128);this.initialCount=0;this.initialFrame=0;
  this.startPending=false;this.startStable=0;this.previousFrame=null;this.outputFrame=null;this.startGaps=0;
  this.lower=0;this.upper=0;this.loop=false;this.mix=null;this.timingPatches=[];
  this.port.onmessage=({data:m})=>{
   if(this.closed)return;
   if(m?.type==='prepare'&&!this.engine&&m.prepared instanceof ArrayBuffer){
    try{
     this.engine=createWorldWasmRenderer(module,m.prepared);this.upper=this.engine.samples;
     if(m.mix){const {left,right,vocalGain,backingGain}=m.mix;if(!(left instanceof Float32Array)||!(right instanceof Float32Array)||left.length!==this.engine.samples||right.length!==left.length||![vocalGain,backingGain].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('Invalid backing PCM');this.mix=m.mix;}
     // Warm the actual synthesis kernel, not just Wasm instantiation. Reset
     // the source cursor and WORLD history before accepting any user edits.
     for(let i=0;i<16;i++)if(this.engine.render(this.initialBlock)!==128)throw Error('WORLD warmup failed');
     if(!this.engine.seek(0))throw Error('WORLD warmup reset failed');
     this.initialBlock.fill(0);this.port.postMessage({type:'ready'});
    }
    catch{this.port.postMessage({type:'fail',samples:0});this.close();}
    return;
   }
   if((m?.type==='start'||m?.type==='seek')&&this.engine){
    if(m.type==='start'){
     const lower=m.lower??0,upper=m.upper??this.engine.samples;
     if(!Number.isInteger(lower)||lower<0||lower%128||!Number.isInteger(upper)||upper<=lower||upper>this.engine.samples||(upper!==this.engine.samples&&upper%128)){this.port.postMessage({type:'fail',samples:0});this.close();return;}
     this.lower=lower;this.upper=upper;this.loop=m.loop===true;
    }
    if(m.frame<this.lower||m.frame>=this.upper||!this.engine.seek(m.frame??0)){this.port.postMessage({type:'fail',samples:this.engine.position()});this.close();return;}
    if(this.play||m.frame>0){this.fadeFrom=this.lastOut;this.fadeLeft=192;}
    this.positionTag=m.tag??0;this.reported=this.engine.position();this.first=true;
    this.initialCount=0;
    // Prime the cold WORLD/Wasm synthesis before announcing playback, not
    // during the first audible quantum. Keep exactly the first source block,
    // so no source samples are skipped and no steady-state queue is added.
    if(!this.play){
     this.initialFrame=this.engine.position();
     this.initialCount=this.engine.render(this.initialBlock);
     if(this.initialCount<=0){this.port.postMessage({type:'fail',samples:this.engine.position()});this.close();return;}
    }
    if(!this.play){this.startPending=true;this.startStable=0;this.previousFrame=null;this.startGaps=0;}
    this.outputFrame=null;return;
   }
   if(m?.type==='close'){this.close();return;}
   if(m?.type==='edit'&&m.timingPatches!==undefined&&!validTimingPatches(m.timingPatches,this.engine.samples)){this.port.postMessage({type:'reject',revision:m.revision});return;}
   if(m?.type!=='edit'||!this.engine?.edit(m.revision,0,m.cents,m.wet,m.formants??null,m.gains??null)){
    this.port.postMessage({type:'reject',revision:m?.revision});return;
   }
   if(m.timingPatches!==undefined){this.timingPatches=m.timingPatches;this.port.postMessage({type:'timing-revision',revision:m.revision,patches:m.timingPatches.length});}
   // A revision arriving before the very first output must not play a stale
   // primed block. Re-prime at the same position with the accepted controls.
   if(this.initialCount>0){
    if(!this.engine.seek(this.initialFrame)||(this.initialCount=this.engine.render(this.initialBlock))<=0){
     this.port.postMessage({type:'fail',samples:this.engine.position()});this.close();
    }
   }
  };
 }
 close(){if(!this.closed){this.closed=true;this.engine?.close();}}
 process(_input,outputs){
  if(this.closed)return false;
  const out=outputs[0]?.[0];
  if(!out)return true;
  if(this.startPending){
   // Hosted audio clocks can jump while the graph is starting. Wait for
   // eight consecutive, silent transport quanta before emitting sample 0.
   // Never do this on a pitch edit, Undo, Redo, or during active playback.
   if(this.previousFrame!==null&&currentFrame!==this.previousFrame+128){this.startStable=0;this.startGaps++;}
   this.previousFrame=currentFrame;this.startStable++;
   if(this.startStable<8){out.fill(0);return true;}
   this.startPending=false;this.play=true;
   this.port.postMessage({type:'startup-stable',frame:currentFrame,stableQuanta:this.startStable,prestartGaps:this.startGaps,tag:this.positionTag});
  }
  if(!this.play)return true;
  if(this.engine.position()===this.upper&&this.loop&&this.initialCount===0){
   if(!this.engine.seek(this.lower)){this.port.postMessage({type:'fail',samples:this.engine.position()});this.close();return false;}
   this.fadeFrom=this.lastOut;this.fadeLeft=192;this.reported=this.lower;
   this.port.postMessage({type:'loop',samples:this.lower,tag:this.positionTag,frame:currentFrame});
  }
  let n;
  if(this.initialCount>0){n=this.initialCount;out.set(this.initialBlock);this.initialCount=0;}
  else n=this.engine.render(out);
  const p=this.engine.position();
  if(n<0){this.port.postMessage({type:'fail',samples:p});this.close();return false;}
  if(this.timingPatches.length)applyTimingPatches(out,p-n,n,this.timingPatches);
  // Smooth only intentional transport jumps. Ordinary editing never takes
  // this path or inserts an extra pause in the device's render stream.
  for(let i=0;i<n&&this.fadeLeft>0;i++,this.fadeLeft--){const mix=1-this.fadeLeft/192;out[i]=this.fadeFrom*(1-mix)+out[i]*mix;}
  if(n>0){
   if(this.outputFrame!==null&&currentFrame!==this.outputFrame+128)this.port.postMessage({type:'render-gap',previous:this.outputFrame,frame:currentFrame,samples:p-n,tag:this.positionTag});
   this.outputFrame=currentFrame;this.lastOut=out[n-1];
  }
  if(this.first){this.first=false;this.port.postMessage({type:'first',frame:currentFrame,samples:p-n,tag:this.positionTag});}
  if(p-this.reported>=512||p===this.upper){this.reported=p;this.port.postMessage({type:'clock',samples:p,tag:this.positionTag,frame:currentFrame,blockSamples:n});}
  if(this.mix){const right=outputs[0]?.[1],mix=this.mix;if(!right){this.port.postMessage({type:'fail',samples:p});this.close();return false;}for(let i=0;i<n;i++){const v=out[i]*mix.vocalGain,k=p-n+i;out[i]=Math.max(-1,Math.min(1,v+mix.left[k]*mix.backingGain));right[i]=Math.max(-1,Math.min(1,v+mix.right[k]*mix.backingGain));}}
  if(p===this.upper&&!this.loop){this.port.postMessage({type:'done',samples:p,tag:this.positionTag});this.close();return false;}
  return true;
 }
}
registerProcessor('jwoo-world-research',ResearchWorldWorklet);
