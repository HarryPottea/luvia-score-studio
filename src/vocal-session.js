import {validateOrderedHistory} from './vocal-ordered-history.js';
// Uncompressed bounded portable container. No extraction paths or executable content.
import {sha256,encodeProject,decodeProject} from './vocal-project.js';
import {validatePlan,buildVocalPlan,applyNoteEdits} from './vocal-core.js';
import {applyVocalRegister,registerShift} from './vocal-register.js';
import {validateAnalysis} from './vocal-analysis.js';
import {normalizeEdits,buildControls} from './vocal-tuning.js';
import {validateTiming} from './vocal-timing.js';
import {readPcmWav,renderIdentity} from './vocal-workflow.js';
import {verifyClip,prepareEnsemble} from './vocal-ensemble-core.js';
export const SESSION_LIMIT=256*1024*1024, META_LIMIT=32*1024*1024;
const magic=new TextEncoder().encode('JWOO54P2');
const fail=m=>{throw Error(m);},exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k.split(',').sort().join(',');
const checkHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function checkedHistory(h,check){
 if(!exact(h,'current,past,future')||!Array.isArray(h.past)||!Array.isArray(h.future)||h.past.length+h.future.length>100)fail('편집 이력 오류');
 return {current:check(h.current),past:h.past.map(check),future:h.future.map(check)};
}
export async function packSession(project,state,assets){
 const projectText=await encodeProject(project),entries=[],parts=[];let size=0;
 for(const [id,bytes] of Object.entries(assets)){
  if(!/^[a-z0-9-]{1,60}$/.test(id)||!(bytes instanceof Uint8Array)||!bytes.length)fail('음원 데이터 오류');
  size+=bytes.length;if(size>SESSION_LIMIT)fail('프로젝트 용량 한도');entries.push({id,size:bytes.length,sha256:await sha256(bytes)});parts.push(bytes);
 }
 if(entries.length>30)fail('음원 수 한도');
 const meta=new TextEncoder().encode(JSON.stringify({schema:'jwoo-audio-session-v2',project:JSON.parse(projectText),state,entries}));
 if(meta.length>META_LIMIT||76+meta.length+size>SESSION_LIMIT)fail('프로젝트 256 MiB 한도');
 const head=new Uint8Array(76);head.set(magic);new DataView(head.buffer).setUint32(8,meta.length,true);head.set(new TextEncoder().encode(await sha256(meta)),12);
 return new Blob([head,meta,...parts],{type:'application/octet-stream'});
}
export async function unpackSession(blob){
 if(!(blob instanceof Blob)||blob.size<77||blob.size>SESSION_LIMIT)fail('프로젝트 크기 오류');
 const head=new Uint8Array(await blob.slice(0,76).arrayBuffer());if(magic.some((x,i)=>head[i]!==x))fail('지원하지 않는 음원 프로젝트');
 const n=new DataView(head.buffer).getUint32(8,true);if(!n||n>META_LIMIT||76+n>blob.size)fail('프로젝트 헤더 오류');
 const raw=new Uint8Array(await blob.slice(76,76+n).arrayBuffer());if(await sha256(raw)!==new TextDecoder().decode(head.subarray(12)))fail('프로젝트 메타데이터 해시 오류');const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));if(!exact(meta,'schema,project,state,entries')||meta.schema!=='jwoo-audio-session-v2'||!Array.isArray(meta.entries)||meta.entries.length>30)fail('프로젝트 형식 오류');
 const project=await decodeProject(JSON.stringify(meta.project)),assets=Object.create(null);let at=76+n;
 for(const e of meta.entries){
  if(!exact(e,'id,size,sha256')||!(/^[a-z0-9-]{1,60}$/).test(e.id)||Object.hasOwn(assets,e.id)||!Number.isSafeInteger(e.size)||e.size<1||at+e.size>blob.size||!checkHash(e.sha256))fail('프로젝트 음원 목록 오류');
  const b=new Uint8Array(await blob.slice(at,at+e.size).arrayBuffer());if(await sha256(b)!==e.sha256)fail('음원 해시 불일치: '+e.id);assets[e.id]=b;at+=e.size;
 }
 if(at!==blob.size)fail('프로젝트 후행 데이터 오류');return {project,state:meta.state,assets};
}
export function projectAudioInputs(p,doc,models){
 const s=p.settings,model=models.find(m=>m.id===s.modelId&&m.gender===s.gender);if(!model)fail('저장된 보컬이 필요합니다.');
 const range={defaultBpm:s.defaultBpm,tempoScale:s.tempoScale,startMeasure:s.startMeasure,endMeasure:s.endMeasure};
 const plan=buildVocalPlan(doc,{...s.lane,...range,lyricVerse:s.verse,chordMode:s.chordMode,missingLyric:s.missingLyric});
 const single={plan:applyVocalRegister(applyNoteEdits(plan,p.singleEdits[0]?.edits||[],model,p.singleEdits[0]?.addedNotes||[]),model,String(registerShift(plan,model,s.register??'0'))),model,style:s.style};
 const rows=p.tracks.length?prepareEnsemble(doc,p.tracks,models,range,{register:false}).map(r=>{const plan=applyVocalRegister(applyNoteEdits(r.plan,p.ensembleEdits.find(e=>e.id===r.id)?.edits||[],r.model),r.model,String(registerShift(r.plan,r.model,p.tracks.find(t=>t.id===r.id)?.register??'0')));return {...r,plan,key:renderIdentity({plan,model:r.model,style:r.style})};}):[];
 return {single,rows};
}
export async function validateSessionAudio(session,expected,ensembleRows=[],{allowDraftEdits=false}={}){
 const {state:s,assets}=session,used=new Set();
 if(!exact(s,'single,ensemble,backing'))fail('프로젝트 상태 오류');
 const take=id=>{if(typeof id!=='string'||!Object.hasOwn(assets,id))fail('음원 누락');used.add(id);return assets[id];};
 const pcm=(id,plan)=>{const b=take(id),a=verifyClip(b,plan);if(a.format!==1||a.bits!==16||a.channels!==1)fail('보컬 PCM16 mono 필요');return {b,a};};
 async function obs(o,b,a){validateAnalysis(o);if(o.sourceSha256!==await sha256(b)||o.samples!==a.frames||o.rate!==a.rate)fail('분석과 음원 불일치');return o;}
 let single=null;
 if(s.single!==null){
  const x=s.single;if(!exact(x,'plan,identity,source,analysis,pitch,timing'+(Object.hasOwn(x??{},'orderedHistory')?',orderedHistory':''))||!expected||x.identity!==renderIdentity(expected)||JSON.stringify(x.plan)!==JSON.stringify(expected.plan))fail('저장 음원과 가창 설정 불일치');
  validatePlan(x.plan);const {b,a}=pcm(x.source,x.plan);single={bytes:b,analysis:null,pitch:null,timing:null};
  if(x.analysis!==null){
   single.analysis=await obs(x.analysis,b,a);
   if(!exact(x.pitch,'history,output')||!exact(x.timing,'history,output,loop'))fail('편집 상태 누락');
   const ph=checkedHistory(x.pitch.history,e=>{const n=normalizeEdits(e,x.plan.notes.length);buildControls(x.analysis,x.plan,n);return n;});
   let pitchBytes=b,pitchOutput=null;
   if(x.pitch.output!==null){if(!exact(x.pitch.output,'asset,observed'))fail('피치 출력 형식');const v=pcm(x.pitch.output.asset,x.plan);if(v.a.rate!==a.rate||v.a.frames!==a.frames)fail('피치 길이 오류');pitchOutput={bytes:v.b,observed:await obs(x.pitch.output.observed,v.b,v.a)};pitchBytes=v.b;}
   const pitchDraft=ph.current.length&&!pitchOutput;if(pitchDraft&&!allowDraftEdits)fail('저장 전 피치 편집을 처리하세요.');if(!ph.current.length&&pitchOutput&&await sha256(pitchBytes)!==await sha256(b))fail('중립 피치 출력 불일치');
   const th=checkedHistory(x.timing.history,t=>validateTiming(t,x.plan,a.rate,a.frames)),loop=x.timing.loop;
   if(!exact(loop,'start,end,loop')||!Number.isFinite(loop.start)||!Number.isFinite(loop.end)||loop.start<0||loop.end> a.seconds+.001||loop.end<=loop.start||typeof loop.loop!=='boolean')fail('반복 구간 오류');
   let timingOutput=null;
   if(x.timing.output!==null){if(pitchDraft)fail('미처리 피치 편집과 시간 출력의 혼합 금지');if(!exact(x.timing.output,'asset,observed,inputSha')||x.timing.output.inputSha!==await sha256(pitchBytes))fail('시간 출력 입력 불일치');const v=pcm(x.timing.output.asset,x.plan);if(v.a.rate!==a.rate||v.a.frames!==a.frames)fail('시간 출력 길이 오류');timingOutput={bytes:v.b,observed:await obs(x.timing.output.observed,v.b,v.a)};}
   const changed=th.current.some(t=>t.start!==t.at||t.end-t.start!==t.length);if(changed&&!timingOutput&&!allowDraftEdits)fail('저장 전 시간 편집을 처리하세요.');if(!changed&&timingOutput&&await sha256(timingOutput.bytes)!==await sha256(pitchBytes))fail('중립 시간 출력 불일치');
   single.pitch={history:ph,output:pitchOutput};single.timing={history:th,output:timingOutput,loop};
   if(Object.hasOwn(x,'orderedHistory'))single.orderedHistory=validateOrderedHistory(x.orderedHistory,{pitch:ph,timing:th});
  }else if(x.pitch!==null||x.timing!==null||Object.hasOwn(x,'orderedHistory'))fail('분석 없는 편집 상태');
 }
 if(!Array.isArray(s.ensemble)||s.ensemble.length>8)fail('성부 목록 오류');
 if(s.ensemble.length&&s.ensemble.length!==ensembleRows.length)fail('성부 음원 집합 불완전');const tracks=[],ids=new Set();
 for(const t of s.ensemble){if(!exact(t,'id,key,source,edited')||ids.has(t.id))fail('성부 상태 오류');ids.add(t.id);const row=ensembleRows.find(r=>r.id===t.id);if(!row||row.key!==t.key)fail('성부와 설정 불일치');const source=pcm(t.source,row.plan);let edited=null;if(t.edited!==null){const v=pcm(t.edited,row.plan);if(v.a.rate!==source.a.rate||v.a.frames!==source.a.frames)fail('성부 편집 출력 길이 오류');edited=v.b;}tracks.push({id:t.id,key:t.key,bytes:source.b,edited});}
 let backing=null;if(s.backing!==null){const x=s.backing;if(!exact(x,'asset,name,confirmed')||typeof x.name!=='string'||x.name.length>180||typeof x.confirmed!=='boolean')fail('반주 상태 오류');const bytes=take(x.asset),a=readPcmWav(bytes);backing={bytes,name:x.name,seconds:a.seconds,rate:a.rate,channels:a.channels,confirmed:x.confirmed};}
 if(used.size!==Object.keys(assets).length)fail('사용되지 않는 음원 데이터');
 return {single,tracks,backing};
}
