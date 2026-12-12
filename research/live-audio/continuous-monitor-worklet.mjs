import {createWorldWasmRenderer} from './world-wasm-core.mjs';
import {applyTimingPatches,validTimingPatches} from './timing-patch-mixer.mjs';
// Next slot must be ready at the exact global sample boundary. Never
// substitute silent samples or an old revision on underflow.
class Continuous extends AudioWorkletProcessor{
 constructor({processorOptions:{module}}){
  super();if(sampleRate!==48000)throw Error('48kHz required');
  this.module=module;this.active=null;this.next=null;this.closed=false;this.play=false;this.pending=false;this.stable=0;this.prev=null;this.outputFrame=null;this.tag=0;this.revision=1;this.first=false;this.reported=0;this.scratch=new Float32Array(128);this.warm=new Float32Array(128);
  this.port.onmessage=({data:m})=>{if(this.closed)return;try{this.message(m);}catch(e){this.fail(e.message);}};
 }
 fail(reason){this.port.postMessage({type:'fail',reason,samples:this.active?this.active.id+this.active.engine.position():0});this.close();}
 close(){this.closed=true;this.active?.engine.close();this.next?.engine.close();this.active=this.next=null;}
 message(m){
  if(m.type==='close'){this.close();return;}
  if(m.type==='revision'){this.revision=Math.max(this.revision,m.revision);return;}
  if(m.type==='prepare'){
   if(this.next||this.active?.id===m.slot)throw Error('Slot limit');
   const engine=createWorldWasmRenderer(this.module,m.prepared);
   const s={id:m.slot,engine,begin:m.begin,end:m.end,terminal:m.terminal,mix:m.mix,patches:[],revision:0};
   if(s.begin<0||s.begin%128||s.end<=s.begin||s.end>engine.samples||!s.terminal&&s.end%128||s.mix&&(s.mix.left.length!==engine.samples||s.mix.right.length!==engine.samples)){engine.close();throw Error('Slot geometry');}
   if(this.active){if(this.active.id+this.active.end!==s.id+s.begin){engine.close();throw Error('Noncontiguous slots');}this.next=s;}else this.active=s;
   for(let i=0;i<16;i++)if(engine.render(this.warm)!==128)throw Error('Slot warmup');
   if(!engine.seek(s.begin))throw Error('Slot seek');
   this.port.postMessage({type:'ready',slot:s.id});return;
  }
  const s=[this.active,this.next].find(s=>s?.id===m.slot);
  // A queued edit for the just retired slot must not touch its successor.
  if(!s)return;
  if(m.type==='edit'){
   if(!validTimingPatches(m.timingPatches,s.engine.samples)||!s.engine.edit(m.revision,0,m.cents,m.wet,m.formants,m.gains))throw Error('Edit rejected');
   s.revision=m.revision;s.patches=m.timingPatches;
   return;
  }
  if(m.type==='start'||m.type==='seek'){
   if(s!==this.active||m.frame>=s.end||!s.engine.seek(m.frame))throw Error('Seek rejected');
   this.tag=m.tag;this.reported=s.id+m.frame;this.first=true;this.outputFrame=null;
   if(!this.play){this.pending=true;this.stable=0;this.prev=null;}return;
  }
 }
 render(s,out){
  const at=s.engine.position(),n=s.engine.render(out);
  if(n<=0||at+n>s.engine.samples)throw Error('Slot render failed');
  if(s.patches.length)applyTimingPatches(out,at,n,s.patches);
  return n;
 }
 process(_input,outputs){
  if(this.closed)return false;
  const out=outputs[0]?.[0];if(!out)return true;
  try{
   if(this.pending){
    if(this.prev!==null&&currentFrame!==this.prev+128)this.stable=0;
    this.prev=currentFrame;if(++this.stable<8)return true;this.pending=false;this.play=true;
   }
   if(!this.play)return true;
   let s=this.active,at=s.engine.position(),n;
   if(at===s.end&&!s.terminal){
    const next=this.next;
    if(!next||next.revision!==this.revision||next.engine.position()!==next.begin)throw Error('Next slot not ready at handoff');
    // Both slots cover the same next global quantum. Blend 128 samples
    // to reduce phase discontinuity; dry source remains numerically equal.
    this.render(s,this.scratch);n=this.render(next,out);if(n!==128)throw Error('Overlap length');
    for(let i=0;i<n;i++){const u=i/127;out[i]=this.scratch[i]+(out[i]-this.scratch[i])*u;}
    s.engine.close();this.active=next;this.next=null;s=next;at=s.begin;
    this.port.postMessage({type:'handoff',slot:s.id,samples:s.id+at,frame:currentFrame});
   }else n=this.render(s,out);
   const p=s.id+at+n;
   if(this.outputFrame!==null&&currentFrame!==this.outputFrame+128)this.port.postMessage({type:'render-gap',previous:this.outputFrame,frame:currentFrame,samples:p-n,tag:this.tag});
   this.outputFrame=currentFrame;
   if(this.first){this.first=false;this.port.postMessage({type:'first',frame:currentFrame,samples:p-n,tag:this.tag});}
   if(p-this.reported>=512||s.engine.position()===s.end){this.reported=p;this.port.postMessage({type:'clock',samples:p,tag:this.tag,frame:currentFrame,blockSamples:n});}
   if(s.mix){const right=outputs[0]?.[1];if(!right)throw Error('Stereo missing');for(let i=0;i<n;i++){const v=out[i]*s.mix.vocalGain,k=at+i;out[i]=Math.max(-1,Math.min(1,v+s.mix.left[k]*s.mix.backingGain));right[i]=Math.max(-1,Math.min(1,v+s.mix.right[k]*s.mix.backingGain));}}
   if(s.terminal&&s.engine.position()===s.end){this.port.postMessage({type:'done',samples:p,tag:this.tag});this.close();return false;}
   return true;
  }catch(e){this.fail(e.message);return false;}
 }
}
registerProcessor('jwoo-world-research',Continuous);
