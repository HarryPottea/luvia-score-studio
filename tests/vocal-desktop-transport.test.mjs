import test from 'node:test';
import assert from 'node:assert/strict';
import {studioPlaybackWindow,studioClockPosition,noteAuditionWindow} from '../src/vocal-desktop-transport.js';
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
