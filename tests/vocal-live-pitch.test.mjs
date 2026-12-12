import test from 'node:test';
import assert from 'node:assert/strict';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../src/vocal-live-pitch.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';
import {buildControls} from '../src/vocal-tuning.js';

function fixture(){
 const plan={duration:3840,tempos:[{position:0,bpm:120},{position:1920,bpm:90}],
  notes:[{position:480,duration:960,tone:57,lyric:'빛'},{position:1920,duration:480,tone:57,lyric:'아'}]};
 const sourceSha256='a'.repeat(64);
 const frames=Array.from({length:480},(_,i)=>[
  i>=50&&i<=300&&i!==105?220*2**(((i-100)*1.2+18*Math.sin(i*Math.PI/9))/1200):0,-.18,.18,.10
 ]);
 frames[110][0]*=2;
 const analysis={version:ANALYSIS_VERSION,sourceSha256,rate:48000,samples:480*480,hopMs:10,frames};
 return {plan,sourceSha256,analysis};
}

test('live center, drift and modulation use the exact offline source-grid values',()=>{
 const ctx=fixture(),live=createLivePitchControls(ctx);
 for(const [i,edit] of [{center:85},{drift:0},{modulation:0}].entries()){
  const edits=[{index:0,edit}];
  assert.ok(live.update(i+1,edits));
  const actual=live.window(45,110),offline=buildControls(ctx.analysis,ctx.plan,edits).controls;
  assert.equal(actual.revision,i+1);
  for(let j=0;j<actual.cents.length;j++){
   const k=45+j,wet=ctx.analysis.frames[k][0]>0?offline[k*5+3]:0;
   assert.equal(actual.wet[j],wet);
   assert.equal(actual.cents[j],wet>0?offline[k*5]:0);
  }
  for(const k of [46,105,110,151])assert.equal(actual.wet[k-45],0);
  assert.ok(live.window(200,40).wet.every(x=>x===0));
 }
});

test('stale and invalid edits are atomic; clearing an edit produces passthrough',()=>{
 const ctx=fixture(),live=createLivePitchControls(ctx);
 assert.ok(live.update(3,[{index:0,edit:{center:50}}]));
 const before=live.window(53,65);
 assert.equal(live.update(2,[]),false);
 assert.throws(()=>live.update(4,[{index:0,edit:{center:999}}]));
 assert.deepEqual(live.window(53,65),before);
 before.cents.fill(0);assert.ok(live.window(53,65).cents.some(x=>x===50));
 ctx.analysis.frames[65][0]=0;
 assert.equal(live.window(65,1).cents[0],50);
 assert.ok(live.update(4,[]));
 assert.ok(live.window(53,65).wet.every(x=>x===0));
});

test('source identity and short bounded window are mandatory',()=>{
 const ctx=fixture();
 assert.throws(()=>createLivePitchControls({...ctx,sourceSha256:'b'.repeat(64)}));
 const live=createLivePitchControls(ctx);
 for(const [start,count] of [[-1,20],[0,0],[0,MAX_LIVE_PITCH_FRAMES+1],[479,2],[1.5,20]])assert.throws(()=>live.window(start,count));
 assert.equal(live.window(479,1).cents.length,1);
});

test('prepared formant and gain use the offline envelope; unvoiced gain is retained',()=>{
 const ctx=fixture(),live=createLivePitchControls(ctx),edits=[{index:0,edit:{formant:2,gain:-6}}];
 assert.ok(live.update(1,edits));
 const r=live.window(45,110),offline=buildControls(ctx.analysis,ctx.plan,edits).controls;
 for(let i=0;i<r.gains.length;i++){
  const p=(i+45)*5;
  assert.ok(Math.abs(r.gains[i]-offline[p+2]*offline[p+4])<1e-6);
  assert.equal(r.formants[i],r.wet[i]>0?offline[p+1]:0);
 }
 assert.equal(r.wet[105-45],0);assert.equal(r.formants[105-45],0);assert.ok(r.gains[105-45]<0);
 assert.ok(live.update(2,[]));assert.ok(live.window(45,110).gains.every(x=>x===0));
});
