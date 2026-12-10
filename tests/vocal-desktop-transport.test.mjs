import test from 'node:test';
import assert from 'node:assert/strict';
import {studioPlaybackWindow,studioClockPosition,noteAuditionWindow,studioBufferWindow,studioNoteHit} from '../src/vocal-desktop-transport.js';
test('full song playback ignores legacy 10-second preview limit',()=>{
 assert.deepEqual(studioPlaybackWindow({duration:120,cursor:79}),{from:79,start:0,end:120,loop:false});
});
test('full song replay resets only at end',()=>{
 assert.equal(studioPlaybackWindow({duration:120,cursor:119.99}).from,0);
 assert.equal(studioPlaybackWindow({duration:120,cursor:0}).from,0);
});
test('loop starts from cursor without shrinking selected loop',()=>{
 assert.deepEqual(studioPlaybackWindow({duration:120,cursor:8,loop:true,start:5,end:10}),{from:8,start:5,end:10,loop:true});
 assert.equal(studioPlaybackWindow({duration:120,cursor:55,loop:true,start:5,end:10}).from,5);
});
test('loop returns to actual loop start after cursor-offset playback',()=>{
 const c={startClock:100,from:8,to:10,loop:true,loopStart:5};
 assert.equal(studioClockPosition({...c,now:101}),9);
 assert.equal(studioClockPosition({...c,now:102}),5);
 assert.equal(studioClockPosition({...c,now:103}),6);
 assert.equal(studioClockPosition({...c,now:107}),5);
});
test('non-loop clock holds at end and before scheduled start',()=>{
 const c={startClock:100,from:79,to:120,loop:false,loopStart:0};
 assert.equal(studioClockPosition({...c,now:99}),79);
 assert.equal(studioClockPosition({...c,now:104}),83);
 assert.equal(studioClockPosition({...c,now:150}),120);
});
test('malformed playback ranges reject rather than silently play',()=>{
 for(const w of [{duration:0,cursor:0},{duration:120,cursor:NaN},{duration:120,cursor:0,loop:true,start:4,end:40},{duration:120,cursor:0,loop:true,start:10,end:9}])assert.throws(()=>studioPlaybackWindow(w));
 assert.equal(studioClockPosition({now:100,startClock:100,from:8,to:10,loop:true,loopStart:9}),null);
});

test('note audition uses exact edited destination without enabling persistent loop',()=>{
 const note={scoreStart:1,scoreEnd:2};
 const seg=[{start:1000,end:2000,at:3000,length:1500}];
 const range=noteAuditionWindow(note,seg,1000,8);
 assert.deepEqual(range,{start:3,end:4.5});
 assert.deepEqual(studioPlaybackWindow({duration:8,cursor:0,loop:true,audition:true,...range}),{from:3,start:3,end:4.5,loop:false});
});
test('split note audition only accepts contiguous fully covered destination',()=>{
 const note={scoreStart:1,scoreEnd:2};
 const first={start:1000,end:1500,at:3000,length:500};
 assert.deepEqual(noteAuditionWindow(note,[first,{start:1500,end:2000,at:3500,length:500}],1000,8),{start:3,end:4});
 assert.equal(noteAuditionWindow(note,[first,{start:1500,end:2000,at:5000,length:500}],1000,8),null);
 assert.equal(noteAuditionWindow(note,[first],1000,8),null);
 assert.equal(noteAuditionWindow(note,[first,{start:1500,end:2000,at:3300,length:500}],1000,8),null);
});
test('note preview rejects tiny, invalid or out of bounds regions',()=>{
 assert.throws(()=>studioPlaybackWindow({duration:5,cursor:1,audition:true,start:1,end:1.01}));
 assert.throws(()=>studioPlaybackWindow({duration:5,cursor:1,audition:true,start:4,end:6}));
 assert.equal(noteAuditionWindow({scoreStart:1,scoreEnd:2},[],1000,8),null);
 assert.equal(noteAuditionWindow({scoreStart:1,scoreEnd:2},[{start:1000,end:2000,at:7900,length:1000}],1000,8),null);
});

test('shared playback uses one bounded full-source buffer across different cursor positions',()=>{
 assert.deepEqual(studioBufferWindow({frames:480000,rate:48000,start:2,end:10,shared:true}),{first:0,last:480000,offset:2,duration:8,whole:true});
 assert.deepEqual(studioBufferWindow({frames:480000,rate:48000,start:7,end:9,shared:true}),{first:0,last:480000,offset:7,duration:2,whole:true});
});
test('large and legacy preview buffers remain clipped to requested PCM frames',()=>{
 assert.deepEqual(studioBufferWindow({frames:48000000,rate:48000,start:2,end:3,shared:true}),{first:96000,last:144000,offset:0,duration:1,whole:false});
 assert.deepEqual(studioBufferWindow({frames:480000,rate:48000,start:2,end:3,shared:false}),{first:96000,last:144000,offset:0,duration:1,whole:false});
 assert.throws(()=>studioBufferWindow({frames:48000,rate:48000,start:0,end:2,shared:true}));
});

test('destination hit follows a shifted note and rejects its old source location',()=>{
 const note={index:0,scoreStart:1,scoreEnd:2,centerCents:6000},seg={start:1000,end:2000,at:3000,length:1500};
 assert.deepEqual(studioNoteHit(3.75,[note],[seg],1000,true),{note,index:0,start:3,end:4.5});
 assert.equal(studioNoteHit(1.5,[note],[seg],1000,true),null);
 assert.deepEqual(studioNoteHit(1.5,[note],[seg],1000,false),{note,index:0,start:1,end:2});
});
test('hit testing preserves the selected split segment and excludes destination gaps',()=>{
 const note={index:0,scoreStart:1,scoreEnd:2,centerCents:6000};
 const segments=[{start:1000,end:1500,at:3000,length:500},{start:1500,end:2000,at:5000,length:750}];
 assert.deepEqual(studioNoteHit(5.25,[note],segments,1000,true),{note,index:1,start:5,end:5.75});
 assert.equal(studioNoteHit(4,[note],segments,1000,true),null);
 assert.equal(studioNoteHit(5.75,[note],segments,1000,true),null);
});

import {desktopPitchWindow,desktopDragThreshold} from '../src/vocal-studio-view.js';
test('desktop view keeps reachable notes and expands for inaccessible measured centers',()=>{const v={min:45,max:59,baseMin:45,baseMax:59};assert.deepEqual(desktopPitchWindow({...v,observed:[52]}),v);const o=desktopPitchWindow({...v,observed:[40]});assert.ok(o.min<40&&o.max>=59);assert.ok(desktopDragThreshold(2)<2);assert.equal(desktopDragThreshold(20),4);});

import {marqueeIndices,fitNoteWindow} from '../src/vocal-studio-view.js';
test('overview fit and marquee use displayed note bounds and deduplicate segments',()=>{const notes=[{index:0,start:.5,end:1,midi:52},{index:0,start:1,end:1.2,midi:52},{index:1,start:2,end:2.5,midi:55},{index:2,start:8,end:9,midi:64}];assert.deepEqual(marqueeIndices(notes,{x:30,y:80,sec:.4,m:56},{x:100,y:10,sec:3,m:50}),[0,1]);assert.deepEqual(marqueeIndices(notes,{x:30,y:80,sec:.4,m:56},{x:30,y:10,sec:3,m:50}),[]);const f=fitNoteWindow(notes.slice(0,3),10,20);assert.ok(f.start<=.5&&f.start+f.span>=2.5&&f.span<10&&f.minMidi<=52&&f.maxMidi>=55);assert.equal(fitNoteWindow([],10,20),null);});

import {groupTimingEdit,initialSegments,createTimingHistory,splitSegment,mergeSegments} from '../src/vocal-timing.js';
const groupedPlan={duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'나'},{position:2400,duration:480,tone:64,lyric:'별'}]};
test('group move and edge changes are one validated history revision, never partial',()=>{const rate=16000,frames=64000,b=initialSegments(groupedPlan,rate,frames),h=createTimingHistory(groupedPlan,rate,frames);
 const moved=groupTimingEdit(b,groupedPlan,rate,frames,[0,1],'move',-1600);assert.equal(moved[0].at,b[0].at-1600);assert.equal(moved[1].at,b[1].at-1600);assert.deepEqual(moved[2],b[2]);assert.deepEqual(b,h.value);assert.ok(h.commit(moved));assert.ok(h.undo());assert.deepEqual(h.value,b);assert.ok(h.redo());assert.deepEqual(h.value,moved);
 const sized=groupTimingEdit(moved,groupedPlan,rate,frames,[0,1],'right',-800);assert.equal(sized[0].length,b[0].length-800);assert.equal(sized[1].length,b[1].length-800);assert.throws(()=>groupTimingEdit(moved,groupedPlan,rate,frames,[0,1],'move',-64000));assert.throws(()=>groupTimingEdit(b,groupedPlan,rate,frames,[0,1],'move',rate*1.5));assert.throws(()=>groupTimingEdit(b,groupedPlan,rate,frames,[0,1],'right',800));assert.deepEqual(h.value,moved);
 const merged=mergeSegments(b,0);assert.throws(()=>groupTimingEdit(merged,groupedPlan,rate,frames,[0,2],'move',-1600));assert.equal(groupTimingEdit(merged,groupedPlan,rate,frames,[0,1],'move',-1600)[0].at,b[0].at-1600);const split=splitSegment(b,0,b[0].start+4000,rate);const splitMoved=groupTimingEdit(split,groupedPlan,rate,frames,[0,1],'move',-1600);assert.equal(splitMoved[1].at,split[1].at-1600);assert.throws(()=>groupTimingEdit(split,groupedPlan,rate,frames,[0,1],'right',-800));
});

test('selection zoom resolves one short note even inside a long recording',()=>{
 const view=fitNoteWindow([{index:0,start:152.4,end:152.6,midi:63.7}],300,48);
 assert.ok(view.span<.27&&view.span>.25);
 assert.ok(view.start<=152.4&&view.start+view.span>=152.6);
 assert.ok(view.minMidi<63.7&&view.maxMidi>63.7&&view.maxMidi-view.minMidi<=2);
});
