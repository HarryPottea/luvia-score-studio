import test from 'node:test';
import assert from 'node:assert/strict';
import { voicedNoteSpans,forEachVoicedRun } from '../src/vocal-studio-view.js';
const rows=(pitches)=>pitches.map(f=>[f,-.05,.05,.03]);
test('note fill and pitch trace leave a common hole inside one score note',()=>{
 const frames=rows([220,221,0,0,219,220,0,218]);
 assert.deepEqual(voicedNoteSpans(frames,0,.08),[{from:0,to:.02},{from:.04,to:.06},{from:.07,to:.08}]);
 const starts=[];forEachVoicedRun(frames,0,.08,(i,_hz,start)=>{if(start)starts.push(i/100);});
 assert.deepEqual(starts,voicedNoteSpans(frames,0,.08).map(s=>s.from));
});
test('visible intervals are clipped to editable note bounds, even within one sample cell',()=>{
 const frames=rows([220,220,0,220]);
 assert.deepEqual(voicedNoteSpans(frames,.005,.036),[{from:.005,to:.02},{from:.03,to:.036}]);
 assert.deepEqual(voicedNoteSpans(frames,.001,.006),[{from:.001,to:.006}]);
 assert.deepEqual(voicedNoteSpans(frames,.021,.029),[]);
});
test('unknown or silent F0 paints no false solid note and preserves audio frames',()=>{
 const frames=rows([0,NaN,Infinity,-2,0]),before=structuredClone(frames);
 assert.deepEqual(voicedNoteSpans(frames,0,.05),[]);
 assert.deepEqual(frames,before);
 assert.deepEqual(voicedNoteSpans(frames,1,.05),[]);
});
