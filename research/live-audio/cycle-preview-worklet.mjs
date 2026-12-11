import {CyclePreview,RATE} from './cycle-preview-core.mjs';
class CyclePreviewWorklet extends AudioWorkletProcessor {
 constructor({processorOptions:{prepared}}){
  super();if(sampleRate!==RATE)throw Error('fixture requires 48 kHz');
  this.engine=new CyclePreview(prepared);this.play=false;this.marked=-1;this.reported=0;
  this.port.onmessage=({data:m})=>{
   if(m?.type==='start'){this.play=true;return;}
   if(m?.type!=='edit'||!this.engine.update(m.revision,m.ratios,m.wet))this.port.postMessage({type:'reject',revision:m?.revision});
  };
 }
 process(_inputs,outputs){
  const out=outputs[0]?.[0];
  if(!out||!this.play)return true;
  if(this.marked!==this.engine.revision){
   this.marked=this.engine.revision;this.port.postMessage({type:'revision',revision:this.marked,position:this.engine.position,frame:currentFrame});
  }
  this.engine.render(out);
  const p=this.engine.position;
  if(p-this.reported>=512||p>=this.engine.pcm.length){this.reported=p;this.port.postMessage({type:'clock',samples:p});}
  if(p>=this.engine.pcm.length){
   this.port.postMessage({type:'done',samples:p,active:this.engine.active,missing:this.engine.missing});
   return false;
  }
  return true;
 }
}
registerProcessor('jwoo-cycle-research',CyclePreviewWorklet);
