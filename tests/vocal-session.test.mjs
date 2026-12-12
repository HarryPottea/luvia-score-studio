import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256,encodeProject,decodeProject} from '../src/vocal-project.js';
import {packSession,unpackSession,validateSessionAudio,projectAudioInputs} from '../src/vocal-session.js';
import {createTuningHistory} from '../src/vocal-tuning.js';
import {createTimingHistory,initialSegments} from '../src/vocal-timing.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';
import {encodePcm16,readPcmWav,renderIdentity} from '../src/vocal-workflow.js';
const el=(localName,children=[],textContent='',a={})=>({localName,children,textContent,getAttribute:k=>a[k]??null,hasAttribute:k=>k in a});
const v=(k,x)=>el(k,[],String(x));
const note=el('note',[el('pitch',[v('step','C'),v('octave',4)]),v('duration',4),el('lyric',[v('text','빛')])]);
const attrs=el('attributes',[v('divisions',1),el('time',[v('beats',4),v('beat-type',4)])]);
const doc={documentElement:el('score-partwise',[el('part',[el('measure',[attrs,note])],'',{id:'P1'})])};
const lane={partId:'P1',voice:'1',staff:'1'},model={id:'a',gender:'여성',noteEditVersion:1,expressions:['pitch','vibrato'],credit:'Vocal A',termsUrl:'https://example.invalid/'};
const xml='<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>';
const project={schema:'jwoo-vocal-project-v1',savedAt:'2026-12-01T08:00:00Z',title:'Fixture',score:{filename:'fixture.musicxml',xml,sha256:await sha256(xml)},settings:{lane,verse:'1',defaultBpm:120,tempoScale:100,startMeasure:1,endMeasure:null,chordMode:'strict',missingLyric:'silence',gender:'여성',modelId:'a',preset:'neutral',style:{power:0,breath:0,expression:100,vibrato:0},backingOffset:0,vocalGain:80,backingGain:65},tracks:[{id:'track-1',name:'Lead',lane,modelId:'a',preset:'neutral',verse:'1',chordMode:'strict',missingLyric:'silence',gain:.8,pan:0,mute:false,solo:false}],singleEdits:[],ensembleEdits:[]};
const {single,rows}=projectAudioInputs(project,doc,[model]),rate=16000,frames=32000,source=encodePcm16({rate,channels:1,frames,sample:i=>.2*Math.sin(2*Math.PI*261.625565*i/rate)}),edited=encodePcm16({rate,channels:1,frames,sample:i=>.1*Math.sin(2*Math.PI*261.625565*i/rate)});
const observe=async bytes=>({version:ANALYSIS_VERSION,sourceSha256:await sha256(bytes),rate,samples:frames,hopMs:10,frames:Array.from({length:200},()=>[261.625565,-.2,.2,.1])});
const analysis=await observe(source),observed=await observe(edited),pitch=createTuningHistory(1),timing=createTimingHistory(single.plan,rate,frames);
pitch.commit([{index:0,edit:{gain:-6}}]);pitch.commit([{index:0,edit:{gain:-8}}]);pitch.undo();
const assets={'single-source':source,'single-pitch':edited,'track-0':source,'track-0-edited':edited,backing:source};
const state={single:{plan:single.plan,identity:renderIdentity(single),source:'single-source',analysis,pitch:{history:pitch.snapshot(),output:{asset:'single-pitch',observed}},timing:{history:timing.snapshot(),output:null,loop:{start:0,end:2,loop:true}}},ensemble:[{id:rows[0].id,key:rows[0].key,source:'track-0',edited:'track-0-edited'}],backing:{asset:'backing',name:'backing.wav',confirmed:true}};
test('portable audio session preserves legacy project, source and edited assets exactly',async()=>{
 const blob=await packSession(project,state,assets),a=await unpackSession(blob),restored=await validateSessionAudio(a,single,rows);
 assert.deepEqual(a.project,project);assert.deepEqual(restored.single.bytes,source);assert.deepEqual(restored.single.pitch.output.bytes,edited);assert.deepEqual(restored.single.pitch.history,pitch.snapshot());assert.deepEqual(restored.tracks[0].edited,edited);assert.deepEqual(restored.backing.bytes,source);assert.equal(restored.backing.confirmed,true);
 assert.deepEqual(await decodeProject(await encodeProject(project)),project);
});
test('container rejects header, manifest and payload corruption, truncation and trailing bytes',async()=>{
 const b=new Uint8Array(await (await packSession(project,state,assets)).arrayBuffer());
 for(const pos of [0,12,80,b.length-1]){const c=b.slice();c[pos]^=1;await assert.rejects(unpackSession(new Blob([c])));}
 await assert.rejects(unpackSession(new Blob([b.slice(0,-1)])));await assert.rejects(unpackSession(new Blob([b,new Uint8Array([0])])));
});
test('preflight rejects stale identity, missing audio, wrong analysis hash, incomplete tracks, invalid history',async()=>{
 for(const x of [
 {...state,single:{...state.single,identity:'wrong'}},
 {...state,single:{...state.single,source:'missing'}},
 {...state,single:{...state.single,analysis:{...analysis,sourceSha256:'a'.repeat(64)}}},
 {...state,single:{...state.single,pitch:{...state.single.pitch,output:null}}},
 {...state,single:{...state.single,pitch:{...state.single.pitch,history:{...pitch.snapshot(),past:[[{index:99,edit:{gain:-6}}]]}}}},
 {...state,ensemble:[{...state.ensemble[0],key:'wrong'}]}
 ])await assert.rejects(validateSessionAudio({project,state:x,assets},single,rows));
});
test('restored pitch and timing undo/redo preserve state without mutation',()=>{
 const p=createTuningHistory(1),h=pitch.snapshot();p.restore(h);assert.deepEqual(p.value,pitch.value);assert.ok(p.redo());assert.equal(p.value[0].edit.gain,-8);assert.ok(p.undo());assert.equal(p.value[0].edit.gain,-6);
 const t=createTimingHistory(single.plan,rate,frames),b=initialSegments(single.plan,rate,frames);assert.ok(t.commit([{...b[0],length:Math.round(b[0].length*.9)}]));const s=t.snapshot(),u=createTimingHistory(single.plan,rate,frames);u.restore(s);assert.deepEqual(u.value,t.value);assert.ok(u.undo());assert.deepEqual(u.value,b);assert.ok(u.redo());assert.deepEqual(u.value,t.value);
 assert.throws(()=>u.restore({current:[{...b[0],at:-1}],past:[],future:[]}));assert.deepEqual(u.value,t.value);
});

test('optional Desktop view survives JSON and audio container, malformed state fails closed',async()=>{
 const view={span:.5,start:.25,minMidi:55,maxMidi:70,cursor:.4,selected:0,target:'actual',details:false,detail:'pitch'};
 const p={...project,workflow:{region:{from:1,to:1},desktopView:view}};
 assert.deepEqual(await decodeProject(await encodeProject(p)),p);
 const restored=await unpackSession(await packSession(p,state,assets));assert.deepEqual(restored.project.workflow.desktopView,view);
 await validateSessionAudio(restored,single,rows);
 for(const change of [{span:0},{minMidi:80,maxMidi:60},{cursor:-1},{selected:6000},{target:'unknown'},{details:'false'},{detail:'fake'},{unexpected:true}])await assert.rejects(encodeProject({...p,workflow:{...p.workflow,desktopView:{...view,...change}}}));
});

test('optional selection/follow metadata remains backward-compatible and validated',async()=>{const v={span:.5,start:.25,minMidi:55,maxMidi:70,cursor:.4,selected:0,target:'actual',details:false,detail:'pitch',selection:[0],follow:true};const p={...project,workflow:{region:{from:1,to:1},desktopView:v}};assert.deepEqual((await decodeProject(await encodeProject(p))).workflow.desktopView,v);const a=await unpackSession(await packSession(p,state,assets));assert.deepEqual(a.project.workflow.desktopView,v);for(const selection of [[0,0],[-1],[6000],[1],['0'],null])await assert.rejects(encodeProject({...p,workflow:{...p.workflow,desktopView:{...v,selection}}}));await assert.rejects(encodeProject({...p,workflow:{...p.workflow,desktopView:{...v,follow:'yes'}}}));});

test('waveform collapse is optional and validated in project metadata',async()=>{const v={span:.5,start:.25,minMidi:55,maxMidi:70,cursor:.4,selected:0,target:'actual',details:false,detail:'pitch',waveCollapsed:true};const p={...project,workflow:{region:{from:1,to:1},desktopView:v}};assert.deepEqual((await decodeProject(await encodeProject(p))).workflow.desktopView,v);await assert.rejects(encodeProject({...p,workflow:{...p.workflow,desktopView:{...v,waveCollapsed:'true'}}}));});

import {augmentVocalPlan,applyNoteEdits,buildUstx} from '../src/vocal-core.js';
test('vocal-only added notes preserve source plan, validate geometry and portable project',async()=>{const base={duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'}]},n={position:0,duration:240,tone:62,lyric:'아'},orig=structuredClone(base);const edited=applyNoteEdits(base,[{index:1,edit:{lyric:'별'}}],model,[n]);assert.deepEqual(base,orig);assert.equal(edited.notes.length,2);assert.equal(edited.notes[0].tone,62);assert.equal(edited.notes[1].edit.lyric,'별');assert.ok(buildUstx(edited,model,project.settings.style).includes('별'));for(const x of [{...n,position:500},{...n,position:-1},{...n,lyric:'+'},{...n,duration:0},{...n,tone:128},{...n,extra:true}])assert.throws(()=>augmentVocalPlan(base,[x]));const p={...project,singleEdits:[{id:'single',edits:[{index:1,edit:{lyric:'별'}}],addedNotes:[n]}]};assert.deepEqual(await decodeProject(await encodeProject(p)),p);assert.equal(p.score.sha256,project.score.sha256);await assert.rejects(encodeProject({...p,singleEdits:[{id:'single',edits:[],addedNotes:[{...n,lyric:'+'}]}]}));});

test('optional ordered audio edit journal round trips without promoting impossible history',async()=>{
 const chron={past:['pitch'],future:['pitch']};
 const s={...state,single:{...state.single,orderedHistory:chron}};
 const restored=await validateSessionAudio(await unpackSession(await packSession(project,s,assets)),single,rows);
 assert.deepEqual(restored.single.orderedHistory,chron);
 await assert.rejects(validateSessionAudio({project,assets,state:{...s,single:{...s.single,orderedHistory:{past:['pitch','timing'],future:[]}}}},single,rows),/불일치/);
});

test('a guarded pitch range restores with its correction and validates saved bounds',async()=>{
 const h=createTuningHistory(1);
 h.commit([{index:0,edit:{dspRange:[45,80]}}]);
 h.commit([{index:0,edit:{center:100,dspRange:[45,80]}}]);
 const s={...state,single:{...state.single,pitch:{...state.single.pitch,history:h.snapshot()}}};
 const restored=await validateSessionAudio(await unpackSession(await packSession(project,s,assets)),single,rows);
 assert.deepEqual(restored.single.bytes,source);
 assert.deepEqual(restored.single.pitch.history,h.snapshot());
 const corrupt=structuredClone(s);corrupt.single.pitch.history.current[0].edit.dspRange=[90,10];
 await assert.rejects(validateSessionAudio({project,assets,state:corrupt},single,rows),/범위/);
});

test('prepared Desktop draft session preserves guarded pitch and timing without materializing WAV',async()=>{
 const p=createTuningHistory(1),h=createTimingHistory(single.plan,rate,frames);
 assert.ok(p.commit([{index:0,edit:{center:100,dspRange:[15,85]}}]));
 const [b]=h.value;assert.ok(h.commit([{...b,length:Math.round(b.length*.9),protectHead:480,protectTail:640}]));
 const a={...assets};delete a['single-pitch'];
 const s={...state,single:{...state.single,pitch:{history:p.snapshot(),output:null},timing:{...state.single.timing,history:h.snapshot(),output:null}}};
 const packed=await unpackSession(await packSession(project,s,a));
 await assert.rejects(validateSessionAudio(packed,single,rows),/저장 전/);
 const r=await validateSessionAudio(packed,single,rows,{allowDraftEdits:true});
 assert.deepEqual(r.single.bytes,source);assert.deepEqual(r.single.pitch.history,p.snapshot());assert.deepEqual(r.single.timing.history,h.snapshot());
 assert.equal(r.single.pitch.output,null);assert.equal(r.single.timing.output,null);
 const stale=structuredClone(packed);stale.state.single.timing.output={asset:'single-timing',observed,inputSha:analysis.sourceSha256};stale.assets['single-timing']=edited;
 await assert.rejects(validateSessionAudio(stale,single,rows,{allowDraftEdits:true}),/혼합 금지/);
});
