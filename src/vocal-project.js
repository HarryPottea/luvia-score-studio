import {validRegister,applyVocalRegister,registerShift} from './vocal-register.js';
// Stage 5: portable, explicitly saved vocal project. No credentials, voice weights or audio.
import {buildVocalPlan,buildUstx,applyNoteEdits,vocalLanes,STYLES} from './vocal-core.js';
import {prepareEnsemble} from './vocal-ensemble-core.js';
import {timelineFor} from './vocal-workflow.js';
export const PROJECT_LIMIT=8*1024*1024,HISTORY_LIMIT=5;
const fail=m=>{throw Error(m);};
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(x,k));
const str=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n;
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const opts=(v,choices)=>choices.includes(v);
const laneOk=l=>exact(l,['partId','voice','staff'])&&Object.values(l).every(x=>str(x,128));
const laneKey=l=>JSON.stringify([l.partId,l.voice,l.staff]);
const chords=['lyric-high','highest','lowest','strict'],missing=['silence','ah'];
export async function sha256(s){const bytes=typeof s==='string'?new TextEncoder().encode(s):s;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export function validateProjectShape(p){
 if(!exact(p,['schema','savedAt','title','score','settings','tracks','singleEdits','ensembleEdits',...(Object.hasOwn(p??{},'workflow')?['workflow']:[])])||p.schema!=='jwoo-vocal-project-v1'||!str(p.title,160)||!str(p.savedAt,40)||!Number.isFinite(Date.parse(p.savedAt)))fail('지원하지 않는 가창 프로젝트');
 if(!exact(p.score,['filename','xml','sha256'])||!str(p.score.filename,180)||/[\\/\x00-\x1f]/.test(p.score.filename)||!str(p.score.xml,PROJECT_LIMIT)||!/^[a-f0-9]{64}$/.test(p.score.sha256)||/<!ENTITY\b|<!DOCTYPE[^>]*\[/i.test(p.score.xml))fail('악보 파일 또는 해시 오류');
 const s=p.settings;
 if(!exact(s,['lane','verse','defaultBpm','tempoScale','startMeasure','endMeasure','chordMode','missingLyric','gender','modelId','preset','style','backingOffset','vocalGain','backingGain',...(Object.hasOwn(s??{},'register')?['register']:[])])||(Object.hasOwn(s??{},'register')&&!validRegister(s.register))||!laneOk(s.lane)||!str(s.verse,12)||!num(s.defaultBpm,20,400)||!num(s.tempoScale,50,200)||!int(s.startMeasure,1,100000)||(s.endMeasure!==null&&!int(s.endMeasure,s.startMeasure,100000))||!opts(s.chordMode,chords)||!opts(s.missingLyric,missing)||!opts(s.gender,['남성','여성','기타'])||!str(s.modelId,300)||!Object.hasOwn(STYLES,s.preset)||!num(s.backingOffset,-600,600)||!num(s.vocalGain,0,100)||!num(s.backingGain,0,100))fail('프로젝트 기본 설정 오류');
 if(!exact(s.style,['power','breath','expression','vibrato'])||!int(s.style.power,-100,100)||!int(s.style.breath,-100,100)||!int(s.style.expression,0,100)||!int(s.style.vibrato,0,100))fail('프로젝트 표현 설정 오류');
 if(!Array.isArray(p.tracks)||p.tracks.length>8)fail('트랙 수 오류');
 const ids=new Set();for(const t of p.tracks){if(!exact(t,['id','name','lane','modelId','preset','verse','chordMode','missingLyric','gain','pan','mute','solo',...(Object.hasOwn(t??{},'register')?['register']:[])])||(Object.hasOwn(t??{},'register')&&!validRegister(t.register))||!/^track-[1-9]\d{0,8}$/.test(t.id)||ids.has(t.id)||!str(t.name,80)||!laneOk(t.lane)||!str(t.modelId,300)||!Object.hasOwn(STYLES,t.preset)||!str(t.verse,12)||!opts(t.chordMode,chords)||!opts(t.missingLyric,missing)||!num(t.gain,0,1)||!num(t.pan,-1,1)||typeof t.mute!=='boolean'||typeof t.solo!=='boolean')fail('잘못된 트랙 설정');ids.add(t.id);}
 function editGroups(groups,allowed){
  if(!Array.isArray(groups)||groups.length>allowed.size)fail('편집 그룹 오류');
  const seen=new Set();let count=0;
  for(const g of groups){if(!exact(g,['id','edits',...(g.id==='single'&&Object.hasOwn(g,'addedNotes')?['addedNotes']:[])])||!allowed.has(g.id)||seen.has(g.id)||!Array.isArray(g.edits)||g.edits.length>6000)fail('편집 그룹 오류');if(Object.hasOwn(g,'addedNotes')&&(!Array.isArray(g.addedNotes)||g.addedNotes.length>512||g.addedNotes.some(n=>!exact(n,['position','duration','tone','lyric'])||!int(n.position,0,1920000)||!int(n.duration,1,1920000)||!int(n.tone,0,127)||typeof n.lyric!=='string'||!/^[가-힣]{1,80}$/.test(n.lyric))))fail('추가 가창 음표 형식 오류');seen.add(g.id);count+=g.edits.length;if(count>48000)fail('편집 수 한도');for(const e of g.edits)if(!exact(e,['index','edit'])||!int(e.index,0,5999)||!object(e.edit))fail('잘못된 음표 편집');}
 }
 editGroups(p.singleEdits,new Set(['single']));editGroups(p.ensembleEdits,ids);
 if(p.workflow!==undefined&&(!exact(p.workflow,['region',...(Object.hasOwn(p.workflow??{},'desktopView')?['desktopView']:[])])||!exact(p.workflow.region,['from','to'])||!int(p.workflow.region.from,1,400)||!int(p.workflow.region.to,p.workflow.region.from,400)))fail('구간 미리 듣기 설정 오류');
 const view=p.workflow?.desktopView;if(view!==undefined&&(!exact(view,['span','start','minMidi','maxMidi','cursor','selected','target','details','detail',...(Object.hasOwn(view,'selection')?['selection']:[]),...(Object.hasOwn(view,'follow')?['follow']:[]),...(Object.hasOwn(view,'waveCollapsed')?['waveCollapsed']:[])])||!num(view.span,.000001,86400)||!num(view.start,0,86400)||!num(view.cursor,0,86400)||!num(view.minMidi,0,126)||!num(view.maxMidi,view.minMidi+.5,127)||!int(view.selected,0,5999)||!opts(view.target,['input','actual'])||typeof view.details!=='boolean'||!opts(view.detail,['pitch','timing'])))fail('Desktop 화면 상태 오류');
 if(view&&Object.hasOwn(view,'selection')&&(!Array.isArray(view.selection)||view.selection.length>6000||new Set(view.selection).size!==view.selection.length||view.selection.some(i=>!int(i,0,5999))||(view.selection.length&&!view.selection.includes(view.selected))))fail('Desktop 선택 상태 오류');
 if(view&&Object.hasOwn(view,'follow')&&typeof view.follow!=='boolean')fail('Desktop 재생 따라가기 설정 오류');
 if(view&&Object.hasOwn(view,'waveCollapsed')&&typeof view.waveCollapsed!=='boolean')fail('Desktop 파형 표시 설정 오류');
 return p;
}
export async function encodeProject(p){validateProjectShape(p);if(await sha256(p.score.xml)!==p.score.sha256)fail('악보 해시 불일치');const text=JSON.stringify(p);if(new TextEncoder().encode(text).length>PROJECT_LIMIT)fail('프로젝트 8 MiB 한도');return text;}
export async function decodeProject(text){if(typeof text!=='string'||new TextEncoder().encode(text).length>PROJECT_LIMIT)fail('프로젝트 8 MiB 한도');let p;try{p=JSON.parse(text);}catch{fail('프로젝트 JSON 오류');}await encodeProject(p);return p;}
export function validateProjectForScore(p,doc,models){
 validateProjectShape(p);const s=p.settings,lanes=new Set(vocalLanes(doc).map(laneKey)),model=models.find(m=>m.id===s.modelId&&m.gender===s.gender);
 if(!model||!lanes.has(laneKey(s.lane)))fail('저장된 보컬 또는 성부를 먼저 준비하세요.');
 const range={defaultBpm:s.defaultBpm,tempoScale:s.tempoScale,startMeasure:s.startMeasure,endMeasure:s.endMeasure};
 const plan=buildVocalPlan(doc,{...s.lane,...range,lyricVerse:s.verse,chordMode:s.chordMode,missingLyric:s.missingLyric});
 const edited=applyVocalRegister(applyNoteEdits(plan,p.singleEdits[0]?.edits||[],model,p.singleEdits[0]?.addedNotes||[]),model,String(registerShift(plan,model,s.register??'0')));timelineFor(edited);buildUstx(edited,model,s.style);
 if(p.workflow?.desktopView?.selection?.some(i=>i>=edited.notes.length))fail('저장된 선택 음표가 현재 악보 범위를 벗어났습니다.');
 if(p.singleEdits.some(g=>g.edits.length||g.addedNotes?.length)&&model.noteEditVersion!==1)fail('최신 가창 엔진이 필요합니다.');
 for(const t of p.tracks)if(!lanes.has(laneKey(t.lane)))fail('저장된 트랙 성부가 없습니다.');
 const rows=p.tracks.length?prepareEnsemble(doc,p.tracks,models,range,{register:false}):[];
 for(const g of p.ensembleEdits){const r=rows.find(r=>r.id===g.id);if(g.edits.length&&r.model.noteEditVersion!==1)fail('최신 가창 엔진이 필요합니다.');buildUstx(applyVocalRegister(applyNoteEdits(r.plan,g.edits,r.model),r.model,String(registerShift(r.plan,r.model,p.tracks.find(t=>t.id===r.id)?.register??'0'))),r.model,r.style);}
 return {plan,model,rows:rows.map(r=>({...r,plan:applyVocalRegister(r.plan,r.model,p.tracks.find(t=>t.id===r.id)?.register??'0')}))};
}
// Explicit checkpoints only. A failed transaction leaves existing revisions intact.
export function openHistory(indexedDB=globalThis.indexedDB){return new Promise((resolve,reject)=>{if(!indexedDB){reject(Error('이 브라우저는 로컬 이력을 지원하지 않습니다.'));return;}const req=indexedDB.open('jwoo-vocal-projects-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('checkpoints');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('다른 창의 프로젝트 저장소를 닫으세요.'));});}
export async function historyList(){const db=await openHistory();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readonly'),r=tx.objectStore('checkpoints').get('history');let data;r.onsuccess=()=>data=Array.isArray(r.result)?r.result:[];tx.oncomplete=()=>resolve(data);tx.onabort=tx.onerror=()=>reject(tx.error||Error('이력 조회 실패'));});}finally{db.close();}}
export async function historySave(p){
 const text=await encodeProject(p),id=await sha256(text),entry={id,savedAt:p.savedAt,title:p.title,scoreHash:p.score.sha256,text};const db=await openHistory();
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readwrite'),store=tx.objectStore('checkpoints'),r=store.get('history');
 r.onsuccess=()=>{const old=Array.isArray(r.result)?r.result:[];store.put([entry,...old.filter(x=>x.id!==id)].slice(0,HISTORY_LIMIT),'history');};
 tx.oncomplete=()=>resolve(entry);tx.onabort=tx.onerror=()=>reject(tx.error||Error('이력 저장 실패'));});}finally{db.close();}
}
export async function historyDelete(id){const db=await openHistory();try{await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readwrite'),store=tx.objectStore('checkpoints'),r=store.get('history');r.onsuccess=()=>store.put((Array.isArray(r.result)?r.result:[]).filter(x=>x.id!==id),'history');tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('이력 삭제 실패'));});}finally{db.close();}}
