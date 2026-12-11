// Run against two binary versions of one locally authorized source. No output
// audio is written; reports the sample-level delta and fixed dry coverage.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorldWasmRenderer,parsePreparedWorld} from './world-wasm-core.mjs';
const [wasm,ref,compact]=process.argv.slice(2);
if(!wasm||!ref||!compact)throw Error('Usage: <renderer.wasm> <prepared-v1.bin> <prepared-v2.bin>');
const module=await WebAssembly.compile(await readFile(wasm));
const data=async p=>{const b=await readFile(p);return {b:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),size:b.length};};
const x=await data(ref),y=await data(compact),a=parsePreparedWorld(x.b),b=parsePreparedWorld(y.b);
assert.ok(y.size/x.size<.54);
assert.deepEqual(a.source,b.source);assert.deepEqual(a.f0,b.f0);
const before=createWorldWasmRenderer(module,x.b),after=createWorldWasmRenderer(module,y.b);
const first=new Float32Array(128),second=new Float32Array(128),cents=new Float32Array(a.controls),wet=new Float32Array(a.controls);
let pos=0,rev=0,max=0,squares=0,affected=0;
try{
 for(;;){
  if(pos%48000===0){
   rev++;cents.fill(rev%2?-250:175);wet.fill(rev%3===0?0:1);
   for(let i=0;i<a.controls;i++)if(i%49<5)wet[i]=0;
   assert.equal(before.edit(rev,0,cents,wet),true);assert.equal(after.edit(rev,0,cents,wet),true);
  }
  const n=before.render(first);assert.ok(n>=0);assert.equal(after.render(second),n);
  if(!n)break;
  for(let i=0;i<n;i++){
   const diff=first[i]-second[i];if(diff!==0)affected++;
   max=Math.max(max,Math.abs(diff));squares+=diff*diff;
  }
  pos+=n;
 }
 assert.equal(pos,a.samples);assert.ok(max<.0002,max);
 console.log(JSON.stringify({samples:pos,revisionCommands:rev,baseBytes:x.size,compactBytes:y.size,maxAbsDelta:max,rmsDelta:Math.sqrt(squares/pos),changedSamples:affected}));
}finally{before.close();after.close();}
