// Research only. Everything except a small revision or the next output
// quantum is prepared/allocated before playback; no browser fetch per block.
const rate=48000,hop=480,quantum=128,fft=4096,bins=2049,maxSamples=30*rate;
export function parsePreparedWorld(buffer) {
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<32)throw Error('Invalid prepared WORLD binary');
 const h=new DataView(buffer),version=h.getUint32(4,true),samples=h.getUint32(12,true),frames=h.getUint32(16,true),size=h.getUint32(20,true);
 if(h.getUint32(0,true)!==0x3154574a||!([1,2].includes(version))||h.getUint32(8,true)!==rate||size!==fft||
    samples<rate/2||samples>(version===1?12*rate:maxSamples)||frames!==Math.floor(samples/hop)+11||h.getUint32(24,true)||h.getUint32(28,true))
   throw Error('Prepared WORLD metadata mismatch');
 let p=32+4*(samples+(samples&1));
 const Spectral=version===1?Float64Array:Float32Array;
 if(buffer.byteLength!==p+8*frames+2*frames*bins*Spectral.BYTES_PER_ELEMENT)throw Error('Prepared WORLD byte count mismatch');
 const source=new Float32Array(buffer,32,samples),f0=new Float64Array(buffer,p,frames);p+=8*frames;
 const spectrum=new Spectral(buffer,p,frames*bins);p+=spectrum.byteLength;
 const aperiodic=new Spectral(buffer,p,frames*bins);
 return {source,f0,spectrum,aperiodic,samples,frames,size,controls:Math.floor(samples/hop)+1};
}
export function createWorldWasmRenderer(module,buffer){
 if(!(module instanceof WebAssembly.Module))throw Error('Expected precompiled WORLD module');
 const src=parsePreparedWorld(buffer);
 // Legacy binary64 inputs must pass the original domain bounds before
 // conversion: a tiny negative float64 must not round into valid -0.
 if(src.spectrum instanceof Float64Array&&(!src.spectrum.every(v=>Number.isFinite(v)&&v>=0&&v<=1e8)||
    !src.aperiodic.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('WORLD Wasm rejected prepared analysis');

 // The fixed research module is self-contained. Never construct imports.
 if(WebAssembly.Module.imports(module).length)throw Error('Unexpected WORLD Wasm imports');
 const e=new WebAssembly.Instance(module).exports;
 e._initialize?.();
 const id=e.jwoo_render_create(src.samples,src.frames,src.size);
 if(!id)throw Error('WORLD Wasm instance did not allocate');
 try{
  const m=e.memory.buffer,view=(type,addr,n)=>{
   if(!addr)throw Error('WORLD Wasm missing buffer');return new type(m,addr,n);
  };
  view(Float32Array,e.jwoo_render_source(id),src.source.length).set(src.source);
  view(Float64Array,e.jwoo_render_f0(id),src.f0.length).set(src.f0);
  view(Float32Array,e.jwoo_render_spectrum_f32(id),src.spectrum.length).set(src.spectrum);
  view(Float32Array,e.jwoo_render_aperiodic_f32(id),src.aperiodic.length).set(src.aperiodic);
  if(e.jwoo_render_seal(id)!==1)throw Error('WORLD Wasm rejected prepared analysis');
  const cents=view(Float32Array,e.jwoo_render_cents(id),src.controls),wet=view(Float32Array,e.jwoo_render_wet(id),src.controls);
  const formant=view(Float32Array,e.jwoo_render_formant(id),src.controls),gain=view(Float32Array,e.jwoo_render_gain(id),src.controls);
  const output=view(Float32Array,e.jwoo_render_output(id),quantum);
  let closed=false;
  return {
   samples:src.samples, controls:src.controls,
   edit(revision,first,targets,mask,formants=null,gains=null){
    if(closed||e.memory.buffer!==m||!Number.isInteger(revision)||revision<1||revision>0xffffffff||
       !Number.isInteger(first)||first<0||first>=src.controls||!(targets instanceof Float32Array)||
       !(mask instanceof Float32Array)||mask.length!==targets.length||!mask.length||mask.length>src.controls-first)return false;
    if((formants!==null&&(!(formants instanceof Float32Array)||formants.length!==targets.length))||(gains!==null&&(!(gains instanceof Float32Array)||gains.length!==targets.length)))return false;
    cents.set(targets);wet.set(mask);
    if(formants)formant.set(formants);else formant.fill(0,0,targets.length);
    if(gains)gain.set(gains);else gain.fill(0,0,targets.length);
    return e.jwoo_render_edit(id,revision,first,targets.length)===1;
   },
   seek(frame){return !closed&&Number.isInteger(frame)&&frame>=0&&frame<src.samples&&frame%quantum===0&&e.jwoo_render_seek(id,frame)===1;},
   render(out){
    if(closed||e.memory.buffer!==m||!(out instanceof Float32Array)||out.length!==quantum)return -1;
    const n=e.jwoo_render_next(id); if(n>0)out.set(output);else out.fill(0);return n;
   },
   position(){return closed?0:e.jwoo_render_position(id);},
   close(){if(!closed){closed=true;e.jwoo_render_destroy(id);}}
  };
 }catch(e2){e.jwoo_render_destroy(id);throw e2;}
}
