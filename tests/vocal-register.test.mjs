import test from 'node:test';
import assert from 'node:assert/strict';
import {applyVocalRegister,registerShift,validRegister} from '../src/vocal-register.js';
const male={gender:'남성'},female={gender:'여성'};
const plan=(tones)=>({notes:tones.map((tone,i)=>({tone,position:i*480,duration:480,lyric:'가',edit:{pitch:[{at:0,cents:10}]}})),timeline:{startTick:0}});
test('one octave difference without mutating original',()=>{const p=plan([60,64,67,72]);const before=JSON.stringify(p);assert.equal(registerShift(p,male,'auto'),-12);assert.equal(registerShift(p,female,'auto'),0);const out=applyVocalRegister(p,male,'auto');assert.deepEqual(out.notes.map(n=>n.tone),[48,52,55,60]);assert.equal(JSON.stringify(p),before);assert.deepEqual(out.notes[0].edit,p.notes[0].edit);assert.equal(out.timeline,p.timeline);});
test('already low or ambiguous stays original',()=>{for(const tones of [[48,52,55,60],[59,64,67],[60,61,62]])assert.equal(registerShift(plan(tones),male,'auto'),0);});
test('explicit shift and legacy default',()=>{const p=plan([60,64,67]);assert.equal(applyVocalRegister(p,male),p);assert.equal(applyVocalRegister(p,male,'0'),p);assert.equal(applyVocalRegister(p,female,'-12').notes[0].tone,48);assert.equal(applyVocalRegister(p,male,'3').notes[0].tone,63);});
test('invalid selection or overflow fails',()=>{for(const bad of ['25','-25','1.5','NaN',12,null]){assert.equal(validRegister(bad),false);assert.throws(()=>registerShift(plan([60]),male,bad));}assert.throws(()=>registerShift(plan([5]),male,'-12'));assert.throws(()=>registerShift(plan([120]),male,'12'));});
