import test from 'node:test';
import assert from 'node:assert/strict';
import {createOrderedHistory,validateOrderedHistory} from '../src/vocal-ordered-history.js';

test('mixed pitch/timing undo and redo follow committed order, not recent focus',()=>{
 const j=createOrderedHistory(),seen=[];
 for(const d of ['pitch','timing','pitch'])j.record(d);
 const apply=(d,dir)=>{seen.push([d,dir]);return true;};
 for(let i=0;i<3;i++)assert.ok(j.travel('undo',apply));
 for(let i=0;i<3;i++)assert.ok(j.travel('redo',apply));
 assert.deepEqual(seen,[['pitch','undo'],['timing','undo'],['pitch','undo'],['pitch','redo'],['timing','redo'],['pitch','redo']]);
 assert.equal(j.peek('redo'),null);
});
test('blocked replay does not pop, new edits invalidate the global redo, and order is capped',()=>{
 const j=createOrderedHistory();j.record('timing');j.record('pitch');
 assert.equal(j.travel('undo',()=>false),false);assert.equal(j.peek('undo'),'pitch');
 assert.ok(j.travel('undo',()=>true));assert.equal(j.peek('redo'),'pitch');
 j.record('timing');assert.equal(j.peek('redo'),null);assert.equal(j.peek('undo'),'timing');
 for(let i=0;i<150;i++)j.record('pitch');assert.equal(j.snapshot().past.length,100);
});
test('bounded restored order must match available domain history depths',()=>{
 const history={pitch:{past:[{}],future:[{}]},timing:{past:[{}],future:[]}},j=createOrderedHistory();
 j.restore({past:['pitch','timing'],future:['pitch']},history);
 assert.equal(j.peek('undo'),'timing');assert.equal(j.peek('redo'),'pitch');
 assert.throws(()=>validateOrderedHistory({past:['timing','timing'],future:[]},history),/불일치/);
 assert.throws(()=>validateOrderedHistory({past:['score'],future:[]},history),/범위/);
 assert.throws(()=>validateOrderedHistory({past:[],future:[],extra:1},history),/형식/);
});
