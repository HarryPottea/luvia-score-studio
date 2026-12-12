import {createWorldWasmRenderer} from './world-wasm-core.mjs';
class ResearchWorldWorklet extends AudioWorkletProcessor{
 constructor({processorOptions:{module}}){
  super();if(sampleRate!==48000)throw Error('WORLD fixture requires 48 kHz');
  this.engine=null;
  this.play=false;this.closed=false;this.reported=0;this.first=true;this.positionTag=0;
  this.lastOut=0;this.fadeFrom=0;this.fadeLeft=0;
  this.port.onmessage=({data:m})=>{
   if(this.closed)return;
   if(m?.type==='prepare'&&!this.engine&&m.prepared instanceof ArrayBuffer){
    try{this.engine=createWorldWasmRenderer(module,m.prepared);this.port.postMessage({type:'ready'});}
    catch{this.port.postMessage({type:'fail',samples:0});this.close();}
    return;
   }
   if((m?.type==='start'||m?.type==='seek')&&this.engine){
    if(!this.engine.seek(m.frame??0)){this.port.postMessage({type:'fail',samples:this.engine.position()});this.close();return;}
    if(this.play||m.frame>0){this.fadeFrom=this.lastOut;this.fadeLeft=192;}
    this.positionTag=m.tag??0;this.reported=this.engine.position();this.first=true;this.play=true;return;
   }
   if(m?.type==='close'){this.close();return;}
   if(m?.type!=='edit'||!this.engine?.edit(m.revision,0,m.cents,m.wet))
    this.port.postMessage({type:'reject',revision:m?.revision});
  };
 }
 close(){if(!this.closed){this.closed=true;this.engine?.close();}}
 process(_input,outputs){
  if(this.closed)return false;
  const out=outputs[0]?.[0];
  if(!out||!this.play)return true;
  const n=this.engine.render(out),p=this.engine.position();
  if(n<0){this.port.postMessage({type:'fail',samples:p});this.close();return false;}
  // Smooth only intentional transport jumps. Ordinary editing never takes
  // this path or inserts an extra pause in the device's render stream.
  for(let i=0;i<n&&this.fadeLeft>0;i++,this.fadeLeft--){const mix=1-this.fadeLeft/192;out[i]=this.fadeFrom*(1-mix)+out[i]*mix;}
  if(n>0)this.lastOut=out[n-1];
  if(this.first){this.first=false;this.port.postMessage({type:'first',frame:currentFrame,samples:p-n,tag:this.positionTag});}
  if(p-this.reported>=512||p===this.engine.samples){this.reported=p;this.port.postMessage({type:'clock',samples:p,tag:this.positionTag,frame:currentFrame,blockSamples:n});}
  if(p===this.engine.samples){this.port.postMessage({type:'done',samples:p,tag:this.positionTag});this.close();return false;}
  return true;
 }
}
registerProcessor('jwoo-world-research',ResearchWorldWorklet);
