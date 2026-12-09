import test from 'node:test';
import assert from 'node:assert/strict';
import {gestureKind,sourceToDestination,destinationToSource,playbackPosition,visibleTime} from '../src/vocal-studio-view.js';
test('context gesture selects edge before movement, then dominant axis',()=>{
 assert.equal(gestureKind({x:11,left:10,right:100,dx:0,dy:30}),'left');assert.equal(gestureKind({x:98,left:10,right:100}),'right');assert.equal(gestureKind({x:50,left:10,right:100,dx:2,dy:1}),null);assert.equal(gestureKind({x:50,left:10,right:100,dx:20,dy:10}),'move');assert.equal(gestureKind({x:50,left:10,right:100,dx:3,dy:-20}),'pitch');
});
test('source/destination coordinate mapping respects moved and stretched segments',()=>{
 const s=[{start:100,end:200,at:300,length:150},{start:400,end:500,at:100,length:80}];assert.equal(sourceToDestination(1.5,s,100),3.75);assert.equal(destinationToSource(3.75,s,100),1.5);assert.equal(destinationToSource(2.5,s,100),null);assert.equal(sourceToDestination(2.5,s,100),2.5);assert.equal(sourceToDestination(4.5,s,100),1.4);
});
test('scheduled audio clock follows start, loop wrap and end without negative elapsed',()=>{
 const base={startClock:10,from:2,to:4};assert.equal(playbackPosition({...base,now:9,loop:true}),2);assert.equal(playbackPosition({...base,now:11,loop:true}),3);assert.equal(playbackPosition({...base,now:12.5,loop:true}),2.5);assert.equal(playbackPosition({...base,now:15,loop:false}),4);assert.equal(playbackPosition({...base,to:2,now:11}),null);
});
test('offscreen playhead hidden and both endpoints visible',()=>{assert.equal(visibleTime(2,2,4),0);assert.equal(visibleTime(6,2,4),1);assert.equal(visibleTime(4,2,4),.5);assert.equal(visibleTime(7,2,4),null);assert.equal(visibleTime(2,2,0),null);});

test('paint and pointer share the same invertible zoomed viewport',async()=>{
 const {editorTransform,editorClientPoint}=await import('../src/vocal-studio-view.js');
 const g={width:800,height:380,left:48,right:792,top:22,bottom:300,start:1.5,span:3.75,minMidi:42,maxMidi:71};
 const axes=editorTransform(g),rect={left:90,top:230,width:503,height:211};
 for(const [seconds,midi] of [[1.5,42],[2.125,53.6],[5.25,71],[6,72]]){
  const px=axes.x(seconds),py=axes.y(midi);
  const q=editorClientPoint({clientX:rect.left+px/g.width*rect.width,clientY:rect.top+py/g.height*rect.height},rect,g);
  assert.ok(Math.abs(q.sec-seconds)<1e-9);assert.ok(Math.abs(q.m-midi)<1e-9);
 }
 assert.equal(editorTransform({...g,span:0}),null);
 assert.equal(editorClientPoint({clientX:1,clientY:1},{...rect,width:0},g),null);
});

test('destination slices respect a tempo break, stretch bounds, fragments and gaps',async()=>{
 const {editorDestinationTimeline}=await import('../src/vocal-studio-view.js');
 const {scoreTimeMap}=await import('../src/vocal-analysis.js');
 const time=scoreTimeMap({duration:1920,tempos:[{position:0,bpm:120},{position:960,bpm:60}],
  notes:[{position:480,duration:960,tone:64,lyric:'빛'}]});
 assert.equal(time.tickToSeconds(480),.5);assert.equal(time.tickToSeconds(1440),2);
 const t=editorDestinationTimeline([{start:50,end:100,at:300,length:75},{start:100,end:200,at:410,length:80}],100);
 assert.equal(t.sourceAt(3),.5);assert.ok(Math.abs(t.sourceAt(3.375)-.75)<1e-12);
 assert.equal(t.sourceAt(3.75),null);assert.equal(t.sourceAt(3.9),null);assert.ok(Math.abs(t.sourceAt(4.5)-1.5)<1e-12);
 const slices=t.slices(3.375,4.5,time.tickToSeconds(480),time.tickToSeconds(1440));
 assert.equal(slices.length,2);assert.ok(Math.abs(slices[0].from-.75)<1e-12);assert.ok(Math.abs(slices[1].to-1.5)<1e-12);
 assert.equal(slices[0].x(1),3.75);assert.equal(slices[1].x(1),4.1);
 assert.equal(editorDestinationTimeline([{start:0,end:50,at:0,length:60},{start:50,end:100,at:59,length:50}],100),null);
});

test('voiced runs break across unmeasured frames and do not extend slice edges',async()=>{
 const {forEachVoicedRun}=await import('../src/vocal-studio-view.js');
 const visits=[];
 forEachVoicedRun([[220],[220],[0],[221],[222],[NaN],[223]],.01,.06,(i,hz,first)=>visits.push([i,hz,first]));
 assert.deepEqual(visits,[[1,220,true],[3,221,true],[4,222,false]]);
 const clipped=[];forEachVoicedRun([[220],[221],[222]],.011,.031,(i,hz,first)=>clipped.push([i,hz,first]));
 assert.deepEqual(clipped,[[2,222,true]]);
});

test('display projection sweeps 6000 regions and preserves partial/moved boundaries',async()=>{
 const {mapEditorRegions}=await import('../src/vocal-studio-view.js');
 const notes=Array.from({length:6000},(_,index)=>({index,scoreStart:index,scoreEnd:index+.5}));
 const base=notes.map(n=>({start:n.scoreStart*100,end:n.scoreEnd*100,at:n.scoreStart*100,length:50}));
 const segments=base.map(s=>new Proxy(s,{get(target,key){if(key==='start'||key==='end')reads++;return target[key];}}));
 let reads=0,lookups=0;
 const out=mapEditorRegions(notes,segments,100,n=>(lookups++,60));
 assert.equal(out.length,6000);assert.equal(lookups,6000);assert.ok(reads<6000*12,'expected linear sweep');
 assert.deepEqual(out.at(-1),{index:5999,start:5999,end:5999.5,midi:60});
 const cut=[{start:0,end:25,at:200,length:30},{start:25,end:50,at:400,length:20}];
 const split=mapEditorRegions(notes.slice(0,1),cut,100,()=>64);
 assert.deepEqual(split,[{index:0,start:2,end:2.3,midi:64},{index:0,start:4,end:4.2,midi:64}]);
});
