import {createWorldWasmRenderer} from './world-wasm-core.mjs';
class ResearchWorldWorklet extends AudioWorkletProcessor{
 constructor({processorOptions:{module}}){
  super();if(sampleRate!==48000)throw Error('WORLD fixture requires 48 kHz');
  this.engine=null;
  this.play=false;this.closed=false;this.reported=0;this.first=true;
  this.port.onmessage=({data:m})=>{
   if(this.closed)return;
   if(m?.type==='prepare'&&!this.engine&&m.prepared instanceof ArrayBuffer){
    try{this.engine=createWorldWasmRenderer(module,m.prepared);this.port.postMessage({type:'ready'});}
    catch{this.port.postMessage({type:'fail',samples:0});this.close();}
    return;
   }
   if(m?.type==='start'&&this.engine){this.play=true;return;}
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
  if(this.first){this.first=false;this.port.postMessage({type:'first',frame:currentFrame});}
  if(p-this.reported>=512||p===this.engine.samples){this.reported=p;this.port.postMessage({type:'clock',samples:p});}
  if(p===this.engine.samples){this.port.postMessage({type:'done',samples:p});this.close();return false;}
  return true;
 }
}
registerProcessor('jwoo-world-research',ResearchWorldWorklet);
