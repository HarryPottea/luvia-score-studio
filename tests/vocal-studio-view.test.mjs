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
