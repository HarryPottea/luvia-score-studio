import test from 'node:test';
import assert from 'node:assert/strict';
import {initialSegments,validateTiming,timingGuard,splitSegment,mergeSegments,expandTiming,createTimingHistory,timingBody} from '../src/vocal-timing.js';
const rate=16000,frames=rate*5,plan={duration:4320,tempos:[{position:0,bpm:120},{position:2880,bpm:60}],notes:[{position:480,duration:960,tone:60,lyric:'나'},{position:1440,duration:480,tone:62,lyric:'빛'},{position:3360,duration:480,tone:64,lyric:'이'}]};
const base=initialSegments(plan,rate,frames);
test('source segment mapping across tempo changes in integer PCM frames',()=>{
 assert.deepEqual(base,[{start:8000,end:24000,at:8000,length:16000},{start:24000,end:32000,at:24000,length:8000},{start:64000,end:80000,at:64000,length:16000}]);
 assert.deepEqual(validateTiming(base,plan,rate,frames),base);
});
test('split and merge restore identity without changing score or source interval coverage',()=>{
 const split=splitSegment(base,0,16000,rate);assert.equal(split.length,4);assert.deepEqual(validateTiming(split,plan,rate,frames),split);assert.deepEqual(mergeSegments(split,0),base);
 const joined=mergeSegments(base,0);assert.equal(joined.length,2);assert.deepEqual(validateTiming(joined,plan,rate,frames),joined);
 assert.throws(()=>mergeSegments(base,1));assert.throws(()=>splitSegment(base,0,8001,rate));
 const resized=joined.map((s,i)=>i?{...s}:{...s,at:4000,length:28000});const validated=validateTiming(resized,plan,rate,frames),expanded=expandTiming(validated,base);assert.equal(expanded.length,3);assert.equal(expanded[0].end,24000);assert.equal(expanded[1].start,24000);assert.equal(expanded[0].at+expanded[0].length,expanded[1].at);
});
test('timing rejects source loss, overlaps, overflow, invalid lengths and out-of-bounds ratios',()=>{
 for(const s of [base.slice(1),base.map((s,i)=>i?s:{...s,start:8001}),base.map((s,i)=>i?s:{...s,at:24000}),base.map((s,i)=>i?s:{...s,length:100}),base.map((s,i)=>i?s:{...s,at:-1}),base.map((s,i)=>i?s:{...s,length:32000}),base.map((s,i)=>i?s:{...s,at:NaN}),base.map((s,i)=>i?s:{...s,extra:1})])assert.throws(()=>validateTiming(s,plan,rate,frames));
 assert.equal(timingGuard(base[0],rate),640);
});
test('timing history atomic undo redo, branch invalidation, reset and copy isolation',()=>{
 const h=createTimingHistory(plan,rate,frames),m=base.map((s,i)=>i?s:{...s,at:4000});assert.ok(h.commit(m));m[0].at=0;assert.equal(h.value[0].at,4000);assert.ok(h.undo());assert.deepEqual(h.value,base);assert.ok(h.redo());assert.equal(h.value[0].at,4000);assert.ok(h.reset());assert.deepEqual(h.value,base);assert.ok(h.undo());assert.ok(h.commit(base.map((s,i)=>i?s:{...s,at:5000})));assert.equal(h.canRedo,false);
});
test('length-prefixed timing request leaves source bytes unchanged',async()=>{
 const bytes=new Uint8Array([1,2,3]),raw=new Uint8Array(await timingBody(bytes,'a'.repeat(64),plan,base).arrayBuffer()),n=new DataView(raw.buffer).getUint32(0,true),meta=JSON.parse(new TextDecoder().decode(raw.slice(4,4+n)));assert.deepEqual(meta.plan,plan);assert.deepEqual(meta.segments,base);assert.deepEqual(raw.slice(4+n),bytes);
});
