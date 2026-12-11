// Compare the new bounded row staging against the prior whole-buffer float64
// renderer and stress a long, unequal source across many WORLD ring wraps.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {createWorldWasmRenderer,parsePreparedWorld} from './world-wasm-core.mjs';
const [packer,wasm,previousWasm,previousCore]=process.argv.slice(2);
assert.ok(packer&&wasm&&previousWasm&&previousCore,'packer wasm prior-wasm prior-core-url required');
const prior=await import(previousCore);
const compile=async p=>WebAssembly.compile(await readFile(p));
const [module,previousModule]=await Promise.all([compile(wasm),compile(previousWasm)]);
const temp=await mkdtemp(path.join(tmpdir(),'jwoo-slots-'));
const rate=48000;
async function prepare(seconds){
 const n=seconds*rate-17,b=Buffer.alloc(n*4);let phase=0;
 for(let i=0;i<n;i++){
  const t=i/rate;phase+=2*Math.PI*(164+32*Math.sin(t*.7)+8*Math.sin(t*21))/rate;
  const gap=Math.floor(t*20)%31<4;
  b.writeFloatLE(gap?0:(.12+.035*Math.sin(t*4))*(Math.sin(phase)+.24*Math.sin(2*phase)),i*4);
 }
 const source=path.join(temp,'src'),output=path.join(temp,'prep');
 await writeFile(source,b);execFileSync(packer,[source,output]);
 const bytes=await readFile(output);
 return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
}
function render(buffer,against){
 const source=parsePreparedWorld(buffer),current=createWorldWasmRenderer(module,buffer);
 const old=against?prior.createWorldWasmRenderer(previousModule,buffer):null;
 const block=new Float32Array(128),ref=new Float32Array(128),cent=new Float32Array(source.controls),wet=new Float32Array(source.controls);
 let rev=0,at=0,last=-10000,sawChanged=0,beforeEditDry=0;
 const timings=[];
 try{
  while(at<source.samples){
   if(at>=rate&&at-last>=rate/2){last=at;rev++;cent.fill(rev%2?210:-175);wet.fill(rev%4?1:0);
    for(let i=0;i<wet.length;i++)if(i%31<4)wet[i]=0;
    assert.equal(current.edit(rev,0,cent,wet),true);if(old)assert.equal(old.edit(rev,0,cent,wet),true);
   }
   const t=performance.now(),n=current.render(block);timings.push(performance.now()-t);
   assert.ok(n>0,at);if(old){assert.equal(old.render(ref),n);assert.deepEqual(block,ref);}
   for(let i=0;i<n;i++){
    if(at+i<rate){assert.equal(block[i],source.source[at+i]);beforeEditDry++;}
    else if(Math.abs(block[i]-source.source[at+i])>.003)sawChanged++;
   }
   at+=n;
  }
  assert.equal(current.render(block),0);assert.equal(beforeEditDry,rate);assert.ok(sawChanged>rate, sawChanged);
  timings.sort((a,b)=>a-b);
  return {samples:at,packedBytes:buffer.byteLength,revisionCount:rev,exactAgainstPrevious:!!old,sawChanged,renderCpuMeasuredInNode:true,p95BlockCpuMs:timings[Math.floor(timings.length*.95)],worstBlockCpuMs:timings.at(-1),physicalLatencyMeasured:false};
 }finally{current.close();old?.close();}
}
try{console.log(JSON.stringify([render(await prepare(12),true),render(await prepare(30),false)]));}finally{await rm(temp,{recursive:true,force:true});}
