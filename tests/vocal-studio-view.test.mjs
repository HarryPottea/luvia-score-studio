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
