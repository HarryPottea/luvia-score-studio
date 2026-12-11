import test from 'node:test';
import assert from 'node:assert/strict';
import {NEUTRAL,normalizeEdit,normalizeEdits,createTuningHistory,replaceEdits,curveValue,buildControls,encodeTuneRequest} from '../src/vocal-tuning.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';
const plan={duration:2880,tempos:[{position:0,bpm:120},{position:1920,bpm:60}],notes:[{position:480,duration:960,tone:60,lyric:'나'},{position:1920,duration:480,tone:62,lyric:'빛'}]};
const obs={version:ANALYSIS_VERSION,sourceSha256:'a'.repeat(64),rate:16000,samples:64000,hopMs:10,frames:Array.from({length:400},(_,i)=>[i>=50&&i<150?261.625565*Math.pow(2,((i-100)*.5+20*Math.sin(i*Math.PI/10))/1200):i>=200&&i<300?293.664768:0,-.2,.2,.1])};
test('canonical non-destructive edits and atomic multi-selection',()=>{
 const h=createTuningHistory(2),input=replaceEdits([],new Set([1,0]),{center:100},2);assert.deepEqual(input.map(x=>x.index),[0,1]);assert.ok(h.commit(input));input[0].edit.center=0;assert.equal(h.value[0].edit.center,100);const copy=h.value;copy[1].edit.center=10;assert.equal(h.value[1].edit.center,100);
 assert.ok(h.commit(replaceEdits(h.value,[1],{gain:-6},2)));assert.ok(h.undo());assert.equal(h.value[1].edit.gain,0);assert.ok(h.redo());assert.equal(h.value[1].edit.gain,-6);assert.ok(h.undo());assert.ok(h.undo());assert.deepEqual(h.value,[]);assert.ok(h.redo());assert.ok(h.commit(replaceEdits(h.value,[0],{formant:2},2)));assert.equal(h.canRedo,false);
});
test('neutral canonical bypass and invalid edits rejected',()=>{
 assert.deepEqual(normalizeEdits([{index:0,edit:{...NEUTRAL,curve:[[0,0],[1,0]]}}],2),[]);
 for(const e of [{center:301},{gain:7},{formant:NaN},{modulation:-1},{drift:201},{transition:0},{curve:[[.5,0],[.4,1]]},{curve:[[1,301]]},{extra:0}])assert.throws(()=>normalizeEdit(e));
 assert.throws(()=>normalizeEdits([{index:0,edit:{center:1}},{index:0,edit:{center:2}}],2));assert.throws(()=>normalizeEdits([{index:2,edit:{center:1}}],2));
 assert.equal(curveValue([[0,0],[.5,100],[1,0]],.25),50);
});
test('source pitch decomposition and local time windows',()=>{
 const before=JSON.stringify(obs),score=JSON.stringify(plan);
 const a=buildControls(obs,plan,[{index:0,edit:{center:100,formant:2,gain:-6,curve:[[0,0],[.5,50],[1,0]]}}]);assert.equal(a.controls.length,2000);assert.equal(a.controls[100*5],150);assert.equal(a.controls[100*5+1],2);assert.equal(a.controls[100*5+2],-6);assert.equal(a.controls[100*5+3],1);assert.equal(a.controls[100*5+4],1);
 assert.equal(a.controls[50*5+3],0);assert.ok(a.controls.slice(150*5).every(x=>x===0));assert.ok(a.controls.slice(0,50*5).every(x=>x===0));assert.deepEqual(a.windows.map(x=>[x.start,x.end]),[[.5,1.5]]);
 const d=buildControls(obs,plan,[{index:0,edit:{modulation:0,drift:0}}]);const target=obs.frames.slice(52,148).map((r,j)=>1200*Math.log2(r[0]/261.625565)+d.controls[(j+52)*5]);assert.ok(Math.max(...target)-Math.min(...target)<.001);
 assert.equal(JSON.stringify(obs),before);assert.equal(JSON.stringify(plan),score);
});
test('binary request metadata and original WAV bytes remain distinct',async()=>{
 const bytes=new Uint8Array([1,2,3]),blob=encodeTuneRequest(bytes,obs.sourceSha256,plan,[{index:0,edit:{center:25}}]),raw=new Uint8Array(await blob.arrayBuffer()),n=new DataView(raw.buffer).getUint32(0,true),meta=JSON.parse(new TextDecoder().decode(raw.slice(4,4+n)));assert.equal(meta.sourceSha256,obs.sourceSha256);assert.equal(meta.edits[0].edit.center,25);assert.deepEqual(raw.slice(4+n),bytes);assert.deepEqual(meta.plan,plan);
});
test('unvoiced pitch fails safely but gain is permitted',()=>{
 const empty={...obs,frames:obs.frames.map(r=>[0,...r.slice(1)])};assert.throws(()=>buildControls(empty,plan,[{index:0,edit:{center:100}}]));assert.doesNotThrow(()=>buildControls(empty,plan,[{index:0,edit:{gain:-6}}]));
});

test('minority octave-size observations do not dominate the drift/modulation fit',()=>{
 const noisy={...obs,frames:obs.frames.map(r=>[...r])};noisy.frames[100][0]*=2;noisy.frames[110][0]/=2;
 const before=JSON.stringify(noisy),edit=[{index:0,edit:{modulation:0,drift:0,gain:-6}}],result=buildControls(noisy,plan,edit);
 assert.equal(result.windows[0].excludedVoiced,2);
 for(const i of [100,110]){assert.equal(result.controls[i*5],0);assert.equal(result.controls[i*5+3],0);assert.equal(result.controls[i*5+4],1);}
 const target=noisy.frames.slice(52,148).flatMap((r,j)=>[100,110].includes(j+52)?[]:[1200*Math.log2(r[0]/261.625565)+result.controls[(j+52)*5]]);
 assert.ok(Math.max(...target)-Math.min(...target)<.001);
 assert.ok(result.controls.every(Number.isFinite));assert.equal(JSON.stringify(noisy),before);
});
test('ambiguous pitch clusters fail closed and the +/-600 cent guard remains',()=>{
 const split={...obs,frames:obs.frames.map((r,i)=>i>=100&&i<150?[r[0]*2,...r.slice(1)]:[...r])};
 assert.throws(()=>buildControls(split,plan,[{index:0,edit:{modulation:0,drift:0}}]),/유성음/);
 assert.doesNotThrow(()=>buildControls(split,plan,[{index:0,edit:{gain:-6}}]));
 assert.throws(()=>buildControls(obs,plan,[{index:0,edit:{center:300,curve:[[0,300],[1,300]],modulation:200,drift:200}}]),/600/);
});

test('direct center, drift and modulation patches preserve other per-note values',async()=>{
 const {pitchDragDelta,pitchDragEdits}=await import('../src/vocal-tuning.js');
 const curve=[[0,12],[1,25]];
 const original=[{index:0,edit:{center:40,drift:80,modulation:90,gain:-6,curve}},{index:1,edit:{drift:170,formant:1}}];
 assert.equal(pitchDragDelta('center',.95),100);
 assert.equal(pitchDragDelta('drift',1),50);
 assert.equal(pitchDragDelta('modulation',-.42,true),-21);
 const drift=pitchDragEdits(original,[0,1],'drift',50,2);
 assert.deepEqual(drift.map(x=>x.edit.drift),[130,200]);
 assert.deepEqual(drift[0].edit.curve,curve);assert.equal(drift[0].edit.center,40);assert.equal(drift[0].edit.modulation,90);assert.equal(drift[1].edit.formant,1);
 const mod=pitchDragEdits(drift,[0],'modulation',-120,2);assert.equal(mod[0].edit.modulation,0);assert.equal(mod[0].edit.drift,130);
 const center=pitchDragEdits(mod,[0],'center',100,2);assert.equal(center[0].edit.center,140);assert.equal(center[0].edit.modulation,0);assert.equal(center[0].edit.gain,-6);
});

test('pen is additive on pro Desktop and retains legacy browser reset semantics',async()=>{
 const {pitchPenPatch,replaceEdits}=await import('../src/vocal-tuning.js');
 const edits=[{index:0,edit:{center:100,drift:140,modulation:70,gain:-6,transition:30}}],curve=[[0,10],[1,40]];
 const desktop=replaceEdits(edits,[0],pitchPenPatch(curve,true),1)[0].edit;
 const legacy=replaceEdits(edits,[0],pitchPenPatch(curve,false),1)[0].edit;
 assert.deepEqual([desktop.center,desktop.drift,desktop.modulation,desktop.gain,desktop.transition],[100,140,70,-6,30]);
 assert.deepEqual([legacy.center,legacy.drift,legacy.modulation,legacy.gain,legacy.transition],[0,100,100,-6,30]);
 assert.deepEqual(desktop.curve,curve);assert.deepEqual(legacy.curve,curve);
});

test('drift alone flattens a sloping held pitch but does not fake an effect on flat input',()=>{
 const contour=(i,slope)=>261.625565*2**((i-100)*slope/1200);
 for(const slope of [0,1.2]){
  const fixture={...obs,frames:obs.frames.map((r,i)=>i>=50&&i<150?[contour(i,slope),...r.slice(1)]:r)};
  const value=v=>buildControls(fixture,plan,[{index:0,edit:{drift:v}}]).controls;
  const a=value(0),b=value(200);
  assert.ok(Math.abs(a[70*5]-29.5*slope)<.00001);
  assert.ok(Math.abs(a[130*5]+30.5*slope)<.00001);
  assert.ok(Math.abs(b[130*5]-30.5*slope)<.00001);
  assert.ok(Math.abs(a[99*5]+a[100*5])<.00001);
 }
});

test('manual DSP ranges persist in undo and preserve both boundary frames',()=>{
 const range=[55,90],edits=replaceEdits([], [0], {dspRange:range}, 2),h=createTuningHistory(2);
 assert.ok(h.commit(edits));range[0]=5;assert.deepEqual(h.value[0].edit.dspRange,[55,90]);
 assert.ok(buildControls(obs,plan,h.value).controls.every(x=>x===0));
 h.commit(replaceEdits(h.value,[0],{center:200},2));
 const c=buildControls(obs,plan,h.value).controls;
 for(let i=0;i<obs.frames.length;i++)if(i<=105||i>=139)assert.equal(c[i*5+3],0);
 assert.equal(c[110*5],200);assert.equal(c[110*5+3],1);
 assert.equal(c[104*5],0);assert.equal(c[140*5],0);
 const saved=h.snapshot(),r=createTuningHistory(2);r.restore(saved);
 assert.ok(r.undo());assert.deepEqual(r.value[0].edit.dspRange,[55,90]);assert.equal(r.value[0].edit.center,0);
 assert.ok(r.redo());assert.deepEqual(r.value,h.value);
 assert.deepEqual(replaceEdits(edits,[0],{dspRange:[0,100]},2),[]);
 assert.deepEqual(replaceEdits(edits,[0],{dspRange:null},2),[]);
 for(const bad of [[85,82],[45,49],[1.2,90],[1,101],[-1,90],[1,90,99],{},[],Array(2)])
  assert.throws(()=>normalizeEdit({dspRange:bad}),/범위/);
 assert.throws(()=>buildControls(obs,plan,[{index:0,edit:{dspRange:[80,90],center:300,curve:[[0,300],[1,300]],modulation:200,drift:200}}]),/600/);
});
test('a manual range cannot apply pitch or formant to an unvoiced tail',()=>{
 const dry={...obs,frames:obs.frames.map((r,i)=>i>=115&&i<150?[0,...r.slice(1)]:r)};
 assert.throws(()=>buildControls(dry,plan,[{index:0,edit:{dspRange:[75,95],center:120}}]),/유성음/);
 assert.throws(()=>buildControls(dry,plan,[{index:0,edit:{dspRange:[75,95],formant:1}}]),/유성음/);
 const c=buildControls(dry,plan,[{index:0,edit:{dspRange:[75,95],gain:-6}}]).controls;
 assert.equal(c[100*5+2],-6);assert.equal(c[135*5+2],-6);
});
