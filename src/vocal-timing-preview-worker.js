// Changed regions only, off the audio callback; the remainder of the
// timeline is still rendered quantum by quantum in the worklet.
import {createWorldWasmRenderer} from '../research/live-audio/world-wasm-core.mjs';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from './vocal-live-pitch.js';
let config=null;
function renderClip(engine,first,n){
 const block=new Float32Array(128),clip=new Float32Array(n),start=Math.floor(first/128)*128;
 if(first<0||first+n>engine.samples||!engine.seek(start))throw Error('Invalid timing source range');
 while(engine.position()<first+n){
  const at=engine.position(),count=engine.render(block);if(count<=0)throw Error('Timing source render failed');
  const a=Math.max(at,first),b=Math.min(at+count,first+n);
  if(b>a)clip.set(block.subarray(a-at,b-at),a-first);
 }
 return clip;
}
function stretch(middle,length){
 const e=config.stretch,ip=e.malloc(middle.byteLength),op=e.malloc(length*4);
 try{
  if(!ip||!op)throw Error('Stretch memory allocation failed');
  new Float32Array(e.memory.buffer,ip,middle.length).set(middle);
  if(e.jwoo_stretch_region(ip,middle.length,op,length)!==1)throw Error('Signalsmith timing preview failed');
  return new Float32Array(e.memory.buffer,op,length).slice();
 }finally{if(ip)e.free(ip);if(op)e.free(op);}
}
function build(edits){
 const {analysis,plan,packs,patches,module}=config;
 const model=createLivePitchControls({analysis,plan,sourceSha256:analysis.sourceSha256});model.update(1,edits);
 const result=patches.map(p=>({start:p.start,end:p.end,at:p.at,manual:p.manual,clip:null}));
 for(let k=0;k<packs.length;k++){
  if(!patches.some(p=>p.pack===k))continue;
  const pack=packs[k],engine=createWorldWasmRenderer(module,pack.data);
  try{
   const count=pack.count,cents=new Float32Array(count),wet=new Float32Array(count),formants=new Float32Array(count),gains=new Float32Array(count);
   for(let i=0;i<count;i+=MAX_LIVE_PITCH_FRAMES){
    const x=model.window(pack.offset+i,Math.min(MAX_LIVE_PITCH_FRAMES,count-i));
    cents.set(x.cents,i);wet.set(x.wet,i);formants.set(x.formants,i);gains.set(x.gains,i);
   }
   if(!engine.edit(1,0,cents,wet,formants,gains))throw Error('Timing pitch revision rejected');
   for(let j=0;j<patches.length;j++){
    const p=patches[j];if(p.pack!==k)continue;
    const input=renderClip(engine,p.first,p.n);
    if(p.n===p.length){result[j].clip=input;continue;}
    const {head,tail,length}=p,mid=stretch(input.subarray(head,input.length-tail),length-head-tail);
    const clip=new Float32Array(length);clip.set(input.subarray(0,head));clip.set(mid,head);clip.set(input.subarray(input.length-tail),length-tail);
    const fade=Math.min(240,head,tail,Math.floor(mid.length/2));
    for(let i=0;i<fade;i++){
     const u=(i+1)/(fade+1);clip[head+i]=input[head+i]*(1-u)+clip[head+i]*u;
     const j=length-tail-1-i;clip[j]=input[input.length-tail-1-i]*(1-u)+clip[j]*u;
    }
    result[j].clip=clip;
   }
  }finally{engine.close();}
 }
 return result;
}
self.onmessage=({data:m})=>{
 try{
  if(m.type==='init'){
   if(config)throw Error('Timing worker already initialized');
   if(WebAssembly.Module.imports(m.stretchModule).length)throw Error('Unexpected timing Wasm imports');
   const stretch=new WebAssembly.Instance(m.stretchModule).exports;stretch._initialize?.();
   config={...m,stretch};self.postMessage({type:'ready'});return;
  }
  if(m.type!=='build'||!config)throw Error('Timing worker not ready');
  const patches=build(m.edits);self.postMessage({type:'patches',revision:m.revision,patches},patches.flatMap(p=>p.clip?[p.clip.buffer]:[]));
 }catch(e){self.postMessage({type:'error',revision:m.revision,message:e.message});}
};
