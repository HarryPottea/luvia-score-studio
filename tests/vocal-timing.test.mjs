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
test('manual onset and coda remain one-to-one; the edited middle maps both ways',async()=>{
 const {timingAnchors,mapTimingFrame}=await import('../src/vocal-timing.js'),{editorDestinationTimeline,sourceToDestination,destinationToSource,mapEditorRegions}=await import('../src/vocal-studio-view.js'),{studioNoteHit,noteAuditionWindow}=await import('../src/vocal-desktop-transport.js');
 const s={...base[0],at:4800,length:19200,protectHead:1600,protectTail:3200},segments=[s,...base.slice(1)];
 assert.deepEqual(validateTiming(segments,plan,rate,frames),segments);
 assert.deepEqual(timingAnchors(s,rate),[1600,3200]);assert.deepEqual(expandTiming(segments,base),segments);
 for(const [input,output] of [[8000,4800],[8800,5600],[9600,6400],[15200,13600],[20800,20800],[22400,22400],[24000,24000]]){
  assert.equal(mapTimingFrame(s,input),output);assert.equal(mapTimingFrame(s,output,true),input);
 }
 const timeline=editorDestinationTimeline(segments,rate),note={index:0,scoreStart:15200/rate,scoreEnd:22400/rate,centerCents:6000};
 const approx=(x,y)=>assert.ok(Math.abs(x-y)<1e-10,[x,y].join(' != '));
 approx(timeline.sourceAt(13600/rate),15200/rate);approx(sourceToDestination(15200/rate,segments,rate),13600/rate);approx(destinationToSource(13600/rate,segments,rate),15200/rate);
 const [slice]=timeline.slices(13600/rate,22400/rate);approx(slice.from,note.scoreStart);approx(slice.to,note.scoreEnd);approx(slice.x(20800/rate),20800/rate);
 const [block]=mapEditorRegions([note],segments,rate,()=>60);approx(block.start,13600/rate);approx(block.end,22400/rate);
 assert.equal(studioNoteHit(13601/rate,[note],segments,rate,true).note,note);
 const region=noteAuditionWindow(note,segments,rate,5);approx(region.start,block.start);approx(region.end,block.end);
});
test('manual anchors survive project history and reject invalid or ambiguous boundaries',()=>{
 const h=createTimingHistory(plan,rate,frames),s={...base[0],protectHead:800,protectTail:2000},segments=[s,...base.slice(1)];
 assert.ok(h.commit(segments));assert.ok(h.undo());const restored=createTimingHistory(plan,rate,frames);restored.restore(JSON.parse(JSON.stringify(h.snapshot())));assert.ok(restored.redo());assert.deepEqual(restored.value,segments);
 assert.throws(()=>splitSegment(segments,0,16000,rate),/자동/);
 assert.throws(()=>mergeSegments(segments,0),/자동/);
 const {protectTail,...missing}=s;
 for(const bad of [missing,{...s,protectHead:0},{...s,protectTail:15000},{...s,length:8000},{...s,protectHead:1.5}])assert.throws(()=>validateTiming([bad,...base.slice(1)],plan,rate,frames));
 const [joined,...rest]=mergeSegments(base,0);assert.throws(()=>validateTiming([{...joined,protectHead:800,protectTail:2000},...rest],plan,rate,frames),/한 원본 음표/);
});

test('prepared timing planner emits only changed patches with original guards at monitor rate',async()=>{
 const {timingPreviewPlan}=await import('../src/vocal-timing-preview.js');
 const wav={rate,frames,seconds:5,channels:1,format:1,bits:16},window={first:0,last:frames,partial:false};
 assert.equal(timingPreviewPlan(base,plan,wav,window).patches.length,0);
 const resized=[{...base[0],length:14400,protectHead:640,protectTail:960},...base.slice(1)];
 const g=timingPreviewPlan(resized,plan,wav,window);
 assert.equal(g.packs.length,1);
 assert.deepEqual(g.patches,[{start:24000,end:72000,at:24000,manual:true,pack:0,first:24000,n:48000,length:43200,head:1920,tail:2880}]);
});
test('timing patch mixer erases source before overlay, preserves unedited samples and supports quantum boundaries',async()=>{
 const {applyTimingPatches,validTimingPatches}=await import('../research/live-audio/timing-patch-mixer.mjs');
 const patch={start:256,end:1024,at:512,manual:true,clip:new Float32Array(256).fill(.5)};
 assert.ok(validTimingPatches([patch],2048));
 const out=new Float32Array(2048).fill(.25);
 for(let first=0;first<out.length;first+=128)applyTimingPatches(out.subarray(first,first+128),first,128,[patch]);
 assert.ok(out.subarray(0,256).every(v=>v===.25));
 assert.ok(out.subarray(256,512).every(v=>v===0));
 assert.ok(out.subarray(512,768).every(v=>v===.5));
 assert.ok(out.subarray(768,1024).every(v=>v===0));
 assert.ok(out.subarray(1024).every(v=>v===.25));
});
