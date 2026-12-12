import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestVowelWindow,suggestedTimingAnchors,occupiedRestConflicts,splitProtectedVowel} from '../src/vocal-pronunciation-protection.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';
import {initialSegments,createTimingHistory} from '../src/vocal-timing.js';
import {buildControls} from '../src/vocal-tuning.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../src/vocal-live-pitch.js';
const rate=48000,samples=rate*4,plan={duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:1920,tone:57,lyric:'빛'},{position:2880,duration:480,tone:57,lyric:'아'}]};
function fixture(){
 const frames=Array.from({length:400},(_,i)=>i>=70&&i<225?[220,-.2,.2,.1]:i>=50&&i<70||i>=225&&i<250||i>=260&&i<266?[0,-.08,.08,.035]:[0,0,0,0]);
 return {version:ANALYSIS_VERSION,sourceSha256:'a'.repeat(64),rate,samples,hopMs:10,frames};
}
test('vowel proposal stays inside contiguous F0 and RMS evidence, with consonant edges reserved',()=>{
 const a=fixture(),before=JSON.stringify(a),r=suggestVowelWindow(a,plan,0);
 assert.equal(r.status,'review');assert.deepEqual(r.dspRange,[11,86]);assert.equal(r.protectHead,10560);assert.equal(r.protectTail,13440);assert.equal(JSON.stringify(a),before);
 const edits=[{index:0,edit:{center:100,formant:1,dspRange:r.dspRange}}],c=buildControls(a,plan,edits).controls;
 const model=createLivePitchControls({analysis:a,plan,sourceSha256:a.sourceSha256});assert.equal(model.update(1,edits),true);
 // Exercise the real bounded control-window contract without weakening its limit.
 assert.throws(()=>model.window(50,200),/프레임 범위/);
 for(let first=50;first<250;first+=MAX_LIVE_PITCH_FRAMES){
  const live=model.window(first,Math.min(MAX_LIVE_PITCH_FRAMES,250-first));
  for(let k=0;k<live.wet.length;k++){const i=first+k;assert.equal(live.wet[k],a.frames[i][0]>0?c[i*5+3]:0);if(i<72||i>=222)assert.equal(c[i*5+3],0);}
 }
 assert.ok(c[150*5+3]>0);
});
test('abstains on multiple strong voiced runs, missing voice and non-single-syllable lyrics',()=>{
 let a=fixture();for(let i=130;i<165;i++)a.frames[i]=[0,-.03,.03,.01];assert.equal(suggestVowelWindow(a,plan,0).status,'unknown');
 a=fixture();a.frames=a.frames.map(()=>[0,0,0,0]);assert.equal(suggestVowelWindow(a,plan,0).status,'unknown');
 assert.equal(suggestVowelWindow(fixture(),{...plan,notes:[{...plan.notes[0],lyric:'사랑'},plan.notes[1]]},0).status,'unknown');
});
test('guard blocks occupied rests, not silent rests, and leaves original history untouched',()=>{
 const a=fixture(),base=initialSegments(plan,rate,samples),original=JSON.stringify(base);
 const moved=base.map((s,i)=>i?s:{...s,at:s.at+Math.round(rate*.16)});
 assert.equal(occupiedRestConflicts(a,plan,base,moved).length,1);
 assert.equal(occupiedRestConflicts(a,plan,moved,moved).length,0);
 a.frames[260]=a.frames[261]=a.frames[262]=a.frames[263]=a.frames[264]=a.frames[265]=[0,0,0,0];
 assert.deepEqual(occupiedRestConflicts(a,plan,base,moved),[]);assert.equal(JSON.stringify(base),original);
});
test('protected late split retains original boundaries, explicit anchors and undo/redo',()=>{
 const a=fixture(),h=createTimingHistory(plan,rate,samples),base=h.value,r=suggestedTimingAnchors(a,plan,base,0);assert.equal(r.status,'review');
 const next=splitProtectedVowel(a,plan,base,0),[left,right]=next;
 assert.equal(left.start,base[0].start);assert.equal(right.end,base[0].end);assert.equal(left.end,right.start);assert.equal(left.at+left.length,right.at);
 assert.equal(left.protectHead,r.protectHead);assert.equal(right.protectTail,r.protectTail);assert.equal(left.protectTail,1440);assert.equal(right.protectHead,1440);
 assert.ok(left.end>base[0].start+(base[0].end-base[0].start)*.5);
 assert.ok(h.commit(next));assert.ok(h.undo());assert.deepEqual(h.value,base);assert.ok(h.redo());assert.deepEqual(h.value,next);
});
test('timing proposal refuses an incompatible compressed destination rather than shortening protection',()=>{
 const a=fixture(),base=initialSegments(plan,rate,samples);
 const compressed=base.map((s,i)=>i?s:{...s,length:Math.round((s.end-s.start)*.76)});
 assert.equal(suggestedTimingAnchors(a,plan,compressed,0).status,'unknown');
});
