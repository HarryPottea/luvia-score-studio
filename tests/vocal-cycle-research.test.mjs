import test from 'node:test';
import assert from 'node:assert/strict';
import {CyclePreview,prepareCycles,HOP,RATE} from '../research/live-audio/cycle-preview-core.mjs';

const n=RATE+17,frames=Array.from({length:Math.ceil(n/HOP)},(_,i)=>[i<75?200:0,-.2,.2,.13]);
const source=Float32Array.from({length:n},(_,i)=>i<RATE*.75?.2*Math.sin(400*Math.PI*i/RATE):.03*Math.sin(i*i*.047));
const ratio=value=>new Float32Array(frames.length).fill(value);
function render(preview,frames){
 const output=new Float32Array(frames);
 for(let p=0;p<output.length;p+=128)preview.render(output.subarray(p,Math.min(p+128,frames)));
 return output;
}
function pitch(buf){
 const periods=[];let prev=-1;
 for(let i=1;i<buf.length;i++)if(buf[i-1]<=0&&buf[i]>0){const p=i-1-buf[i-1]/(buf[i]-buf[i-1]);if(prev>=0)periods.push(p-prev);prev=p;}
 return RATE/(periods.reduce((a,b)=>a+b,0)/periods.length);
}
test('prepared preview changes real samples without modifying its source or bypassed region',()=>{
 const copy=source.slice(),preview=new CyclePreview(prepareCycles(source,frames)),before=render(preview,4800);
 assert.deepEqual(before,source.slice(0,4800));
 const wet=ratio(1);wet.fill(0,65);
 assert.equal(preview.update(1,ratio(Math.pow(2,200/1200)),wet),true);
 const out=render(preview,n-4800);
 assert.ok(Math.abs(1200*Math.log2(pitch(out.subarray(5000,14000))/200)-200)<10);
 assert.deepEqual(out.subarray(65*HOP-4800),source.subarray(65*HOP));
 assert.deepEqual(source,copy);assert.equal(preview.position,n);
 assert.ok(out.every(x=>Number.isFinite(x)&&Math.abs(x)<.21));
});
test('stale, out-of-bounds and unbounded candidates are rejected before render',()=>{
 const preview=new CyclePreview(prepareCycles(source,frames));
 assert.equal(preview.update(1,ratio(1),ratio(0)),true);
 assert.equal(preview.update(1,ratio(1.2),ratio(1)),false);
 assert.equal(preview.update(2,ratio(1.6),ratio(1)),false);
 assert.equal(preview.update(2,ratio(1),ratio(1.01)),false);
 assert.equal(preview.revision,1);
 assert.throws(()=>prepareCycles(source,[]),/bounds/);
 assert.throws(()=>prepareCycles(source.slice(0,500),frames),/bounds/);
 assert.deepEqual(render(preview,4800),source.slice(0,4800));
});
