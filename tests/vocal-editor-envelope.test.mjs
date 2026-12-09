import assert from 'node:assert/strict';
import test from 'node:test';
import {noteEnvelope} from '../src/vocal-editor-envelope.js';

test('bounded note envelope follows measured amplitude without modifying input',()=>{
 const f=Object.freeze(Array.from({length:10},(_,i)=>Object.freeze([220,i>=4&&i<6?-.5:-.02,.02,.01])));
 const e=noteEnvelope(f,0,.1,5);
 assert.equal(e.length,5);
 assert.equal(e[0],.20);assert.equal(e.at(-1),.20);
 assert.ok(e[2]>e[1]&&e[2]>e[3]);
 assert.ok(e.every(v=>v>0&&v<=1));
 assert.equal(f[4][1],-.5);
 assert.equal(noteEnvelope(f,0,.1,1000).length,32);
});
test('empty, out-of-range and invalid geometry produce no envelope',()=>{
 for(const a of [[[],0,1,9],[[[0,0,0,0]],0,1,2],[[[0,0,0,0]],4,5,8],[[[0,0,0,0]],0,NaN,8]])assert.deepEqual(noteEnvelope(...a),[]);
});
