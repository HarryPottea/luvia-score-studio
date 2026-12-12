import test from 'node:test';
import assert from 'node:assert/strict';
import {longPreviewWindow} from '../src/vocal-long-preview.js';
test('continuous windows cover long sources once on the analysis and audio lattice',()=>{
 for(const rate of [16000,44100,48000,96000])for(const seconds of [30.01,48,120,609.97])for(const cursor of [0,5,seconds-.01]){
  const wav={rate,frames:Math.round(seconds*rate)};
  let w=longPreviewWindow(wav,cursor),count=0;
  assert.ok(w.start>=w.first&&w.start<w.cut);
  for(;;){
   assert.equal(w.first%(rate/25),0);assert.equal(w.begin%128,0);
   assert.ok(w.last-w.first<=12*rate&&w.last-w.first>=rate/2);
   if(w.cut===wav.frames){assert.equal(w.offset+w.end,Math.ceil(wav.frames*48000/rate));break;}
   assert.equal(w.end%128,0);assert.ok(w.last-w.cut>=rate);
   const n=longPreviewWindow(wav,0,w);
   assert.equal(w.cut,n.start);assert.equal(w.offset+w.end,n.offset+n.begin);assert.ok(n.cut>w.cut&&n.first<w.cut);
   w=n;if(++count>70)throw Error('window planning loop');
  }
 }
});
test('continuous planner rejects short sources and non-finite cursor',()=>{assert.throws(()=>longPreviewWindow({rate:48000,frames:480000},0));assert.throws(()=>longPreviewWindow({rate:48000,frames:4800000},NaN));});
