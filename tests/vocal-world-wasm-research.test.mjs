import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePreparedWorld,createWorldWasmRenderer} from '../research/live-audio/world-wasm-core.mjs';

const make=(samples=24001,version=1)=>{
 const frames=Math.floor(samples/480)+11, f0Start=32+4*(samples+(samples&1));
 const buf=new ArrayBuffer(f0Start+8*frames+(version===1?16:8)*frames*2049),h=new DataView(buf);
 [0x3154574a,version,48000,samples,frames,4096,0,0].forEach((x,i)=>h.setUint32(i*4,x,true));
 return {buf,h,frames,f0Start};
};
test('prepared WORLD parser validates the padded layout and distinct spectral spans',()=>{
 const {buf,h,frames,f0Start}=make();
 h.setFloat32(32,.5,true);h.setFloat64(f0Start,220,true);
 const p=parsePreparedWorld(buf);
 assert.equal(p.controls,51);assert.equal(p.frames,frames);assert.equal(p.source[0],.5);
 assert.equal(p.f0[0],220);assert.equal(p.spectrum.length,frames*2049);
 assert.equal(p.aperiodic.byteOffset,p.spectrum.byteOffset+p.spectrum.byteLength);
 assert.equal(p.aperiodic.byteOffset+p.aperiodic.byteLength,buf.byteLength);
});
test('prepared WORLD parser rejects malformed version, impossible frame count and trailing bytes',()=>{
 const {buf,h}=make();
 assert.throws(()=>parsePreparedWorld(buf.slice(0,-1)),/byte count/);
 assert.throws(()=>parsePreparedWorld(new Uint8Array(buf)),/Invalid/);
 h.setUint32(16,0xffffffff,true);assert.throws(()=>parsePreparedWorld(buf),/metadata/);
 h.setUint32(16,61,true);h.setUint32(4,0,true);assert.throws(()=>parsePreparedWorld(buf),/metadata/);
});
test('research wasm bridge rejects non-module values before prepared buffers are touched',()=>{
 assert.throws(()=>createWorldWasmRenderer({},new ArrayBuffer(0)),/precompiled/);
});

test('compact spectral transfer preserves the float64 pitch lane and halves table bytes',()=>{
 const v1=make(),v2=make(24001,2);
 const p=parsePreparedWorld(v2.buf);
 assert.ok(p.f0 instanceof Float64Array);
 assert.ok(p.spectrum instanceof Float32Array&&p.aperiodic instanceof Float32Array);
 assert.ok(v2.buf.byteLength/v1.buf.byteLength<.53);
});
