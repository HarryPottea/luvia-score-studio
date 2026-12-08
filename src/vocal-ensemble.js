import {REGISTER_OPTIONS,applyVocalRegister,registerShift} from './vocal-register.js';
import JSZip from 'jszip';
import {saveResultText} from './file-save.js';
import {mountNoteEditor} from './vocal-note-editor.js';
import {renderIdentity} from './vocal-workflow.js';
import {prepareEnsemble,ensembleIdentity,audioIdentity,renderEnsemble,ClipCache,ensembleManifest,MAX_TRACKS,verifyClip} from './vocal-ensemble-core.js';
const presets=[['neutral','기본'],['musical','뮤지컬'],['soft','부드럽게'],['sad','슬프게'],['strong','힘 있게']];
export function mountEnsemble({dialog,context,isLocked,lock,render,saveFile,getEdited=()=>null}){
 const root=document.createElement('section');root.className='vocal-ensemble';root.innerHTML='<h3>Ensemble / 멀티 보컬</h3><p>악보 성부별 캐릭터와 보컬 지정 · 최대 8트랙 · 위의 마디 범위와 템포를 공유합니다.</p><div data-ens-rows></div><div class="vocal-actions"><button type="button" data-ens-add>＋ 보컬 트랙</button><button type="button" data-ens-render>전체 가창 생성 / 재시도</button><button type="button" data-ens-cancel disabled>대기열 중단</button></div><p data-ens-status role="status" aria-live="polite">설치된 보컬과 악보 성부를 지정하세요.</p><div class="vocal-actions"><button type="button" data-ens-preview disabled>합창 믹스 듣기</button><button type="button" data-ens-backing disabled>반주 포함 미리 듣기</button><button type="button" data-ens-export disabled>Logic 멀티트랙 ZIP 저장</button></div><audio data-ens-audio controls hidden></audio><p>성부별 원음 스템과 믹스는 같은 시작 위치와 길이로 출력됩니다. 중단은 현재 엔진 요청 종료 후 다음 성부를 시작하지 않습니다.</p>';
 dialog.append(root);
 const q=s=>root.querySelector(s),list=q('[data-ens-rows]'),audio=q('[data-ens-audio]'),cache=new ClipCache();
 let replacements=new Map(),noteEditor=null,tracks=[],serial=0,active=false,stop=false,result=null,url=null,sourceSignature='',seenDoc=null,seenName=null,modelSignature='',lastRange='',previewTicket=0;
 const msg=s=>q('[data-ens-status]').textContent=s;
 const safe=(fn)=>{try{return fn();}catch{return null;}};
 const baseInputs=()=>{const c=context();return prepareEnsemble(c.doc,tracks,c.models,c.range,{register:false});};
 const inputs=()=>baseInputs().map(r=>{const plan=applyVocalRegister(noteEditor?.apply(r.plan,r.model,r.id)||r.plan,r.model,String(registerShift(r.plan,r.model,tracks.find(t=>t.id===r.id)?.register??'0')));return {...r,plan,key:renderIdentity({plan,model:r.model,style:r.style})};});
 const currentAudio=()=>safe(()=>audioIdentity(inputs()));
 const currentFull=()=>safe(()=>ensembleIdentity(inputs()));
 function clearPreview(){previewTicket++;audio.pause();audio.hidden=true;audio.removeAttribute('src');audio.load();if(url)URL.revokeObjectURL(url);url=null;}
 function invalidate(text,clear=false){clearPreview();result=null;if(clear){cache.clear();replacements.clear();}if(text)msg(text);}
 function controls(){const c=context(),locked=active||isLocked(),usable=!!c.doc&&c.lanes.length>0&&c.models.length>0,ready=!!result&&result.identity===currentAudio();
  q('[data-ens-add]').disabled=locked||!usable||tracks.length>=MAX_TRACKS;q('[data-ens-render]').disabled=locked||!usable||!tracks.length;
  q('[data-ens-cancel]').disabled=!active||stop;
  for(const [id,v] of replacements){const row=safe(()=>inputs().find(r=>r.id===id));if(!row||row.key!==v.key)replacements.delete(id);}
  q('[data-ens-preview]').disabled=locked||!ready;q('[data-ens-backing]').disabled=locked||!ready||!c.backing;q('[data-ens-export]').disabled=locked||!ready;
  for(const e of list.querySelectorAll('input,select,button'))e.disabled=locked;for(const t of tracks){const e=q('[data-ens-state="'+t.id+'"]');if(e&&replacements.has(t.id))e.textContent='튜닝 연결';const b=q('[data-ens-clear-edited="'+t.id+'"]');if(b)b.disabled=locked||!replacements.has(t.id);}noteEditor?.sync();
 }
 function field(row,label,el){const l=document.createElement('label');l.textContent=label;l.append(el);row.append(l);return el;}
 function select(row,label,key,value,options,onchange){
  const s=document.createElement('select');s.dataset.ensField=key;
  const values=new Set(options.map(([v])=>v));if(!values.has(value)){const o=new Option('선택 필요',value);o.disabled=true;s.add(o);}
  for(const [v,name] of options)s.add(new Option(name,v));s.value=value;s.onchange=()=>onchange(s.value);return field(row,label,s);
 }
 function input(row,label,key,value,type,attrs,onchange){const el=document.createElement('input');el.type=type;el.dataset.ensField=key;Object.assign(el,attrs);if(type==='checkbox')el.checked=value;else el.value=String(value);el.onchange=()=>onchange(type==='checkbox'?el.checked:type==='number'?Number(el.value):el.value);return field(row,label,el);}
 function changed(track,key,value){
  const next=key==='lane'?safe(()=>JSON.parse(value)):value;if(next===null)return;
  track[key]=next;clearPreview();
  if(result&&result.identity!==currentAudio())invalidate('성부 또는 보컬 설정 변경 · 다시 생성하세요.');
  else if(result)msg('믹서 설정 변경 · 다시 믹스하거나 내보낼 수 있습니다.');
  else msg('트랙 설정이 변경되었습니다.');
  controls();
 }
 function draw(){
  const c=context();list.replaceChildren();
  for(const [index,track] of tracks.entries()){
   const card=document.createElement('div');card.className='vocal-track';card.dataset.ensTrack=track.id;
   const head=document.createElement('div');head.className='vocal-track-head';const title=document.createElement('strong');title.textContent='TRACK '+String(index+1).padStart(2,'0');
   const state=document.createElement('span');state.dataset.ensState=track.id;state.textContent='대기';
   const del=document.createElement('button');del.type='button';del.dataset.ensRemove=track.id;del.textContent='삭제';del.onclick=()=>{tracks=tracks.filter(t=>t!==track);invalidate('트랙이 변경되었습니다.');draw();};
   const use=document.createElement('button');use.type='button';use.dataset.ensUseEdited=track.id;use.textContent='현재 튜닝 음원 적용';use.onclick=()=>{if(active||isLocked())return;try{const row=inputs().find(r=>r.id===track.id),e=getEdited();if(!e||e.identity!==row.key)throw Error('현재 보컬의 성부·모델·음역·가창 설정이 이 트랙과 일치해야 합니다.');verifyClip(e.original,row.plan);verifyClip(e.bytes,row.plan);replacements.set(row.id,{key:row.key,original:e.original,bytes:e.bytes});clearPreview();msg(row.name+' · 튜닝 음원 연결 완료');controls();}catch(e){msg(e.message);}};
   const unuse=document.createElement('button');unuse.type='button';unuse.dataset.ensClearEdited=track.id;unuse.textContent='튜닝 연결 해제';unuse.onclick=()=>{if(active||isLocked())return;replacements.delete(track.id);clearPreview();controls();};
   head.append(title,state,del,use,unuse);card.append(head);const fields=document.createElement('div');fields.className='vocal-fields';card.append(fields);
   const set=(key,v)=>changed(track,key,v);
   input(fields,'캐릭터 / 트랙 이름','name',track.name,'text',{maxLength:80},v=>set('name',v));
   select(fields,'악보 파트 · 성부','lane',JSON.stringify(track.lane),c.lanes.map(x=>[x.value,x.label]),v=>set('lane',v));
   select(fields,'보컬 모델','modelId',track.modelId,c.models.map(m=>[m.id,m.label+' · '+m.gender]),v=>set('modelId',v));
   select(fields,'가창 음역','register',track.register??'0',REGISTER_OPTIONS,v=>set('register',v));
   select(fields,'가창 스타일','preset',track.preset,presets,v=>set('preset',v));
   input(fields,'가사 번호','verse',track.verse,'text',{maxLength:12},v=>set('verse',v));
   select(fields,'화음 음 선택','chordMode',track.chordMode,[['lyric-high','가사 우선'],['highest','최고음'],['lowest','최저음'],['strict','단선율만']],v=>set('chordMode',v));
   select(fields,'가사 없는 음표','missingLyric',track.missingLyric,[['silence','무음'],['ah','아로 가창']],v=>set('missingLyric',v));
   input(fields,'볼륨 %','gain',track.gain*100,'number',{min:0,max:100,step:1},v=>set('gain',v/100));
   input(fields,'팬 L −100 / R +100','pan',track.pan*100,'number',{min:-100,max:100,step:1},v=>set('pan',v/100));
   input(fields,'Mute','mute',track.mute,'checkbox',{},v=>set('mute',v));
   input(fields,'Solo','solo',track.solo,'checkbox',{},v=>set('solo',v));
   list.append(card);
  }
  controls();
 }
 function sync(){
  const c=context(),sources=JSON.stringify([c.lanes,c.models.map(m=>[m.id,m.label,m.gender,m.credit,m.termsUrl,m.phonemizer,m.expressions])]),models=JSON.stringify(c.models.map(m=>[m.id,m.phonemizer,m.credit,m.termsUrl,m.expressions]));
  if(c.doc!==seenDoc||c.filename!==seenName){const different=c.filename!==seenName&&seenName!==null;if(different){tracks=[];sourceSignature='';noteEditor?.clear();}invalidate('악보가 변경되었습니다. 성부를 확인하세요.',true);seenDoc=c.doc;seenName=c.filename;}
  if(models!==modelSignature){if(modelSignature)invalidate('설치 보컬 목록이 변경되었습니다.',true);modelSignature=models;}
  if(sources!==sourceSignature){sourceSignature=sources;draw();}
  if(result&&result.identity!==currentAudio())invalidate('악보 또는 가창 설정 변경 · 다시 생성하세요.');
  lastRange=JSON.stringify(c.range);controls();
 }
 q('[data-ens-add]').onclick=()=>{
  const c=context();if(active||isLocked()||tracks.length>=MAX_TRACKS||!c.lanes.length||!c.models.length)return;
  const lane=c.lanes.find(l=>!tracks.some(t=>JSON.stringify(t.lane)===l.value))||c.lanes[0];
  tracks.push({id:'track-'+(++serial),name:'Vocal '+(tracks.length+1),lane:JSON.parse(lane.value),modelId:c.models[tracks.length%c.models.length].id,preset:'neutral',register:'auto',verse:'1',chordMode:'lyric-high',missingLyric:'silence',gain:.8,pan:0,mute:false,solo:false});invalidate();draw();
 };
 function setActive(value){active=value;lock(value);controls();}
 function worker(rows,options){return new Promise((resolve,reject)=>{const w=new Worker(new URL('./vocal-ensemble-worker.js',import.meta.url),{type:'module'});let done=false;const finish=(fn,v)=>{if(done)return;done=true;clearTimeout(timer);w.terminate();fn(v);};const timer=setTimeout(()=>finish(reject,Error('오디오 처리 시간 한도')),120000);w.onmessage=e=>e.data.ok?finish(resolve,e.data.result):finish(reject,Error(e.data.error));w.onerror=()=>finish(reject,Error('앙상블 오디오 처리 실패'));w.onmessageerror=()=>finish(reject,Error('앙상블 오디오 데이터 오류'));w.postMessage({rows,options});});}
 q('[data-ens-render]').onclick=async()=>{
  if(active||isLocked())return;let rows;try{rows=inputs();}catch(e){msg(e.message);return;}
  for(const row of rows){const v=replacements.get(row.id);if(v?.key===row.key)cache.set(row.key,v.original);}
  const id=audioIdentity(rows),doc=context().doc;stop=false;invalidate();setActive(true);
  for(const e of list.querySelectorAll('[data-ens-state]'))e.textContent='대기';
  try{
   const output=await renderEnsemble(rows,{cache,render,isCurrent:()=>context().doc===doc&&currentAudio()===id,shouldStop:()=>stop,onProgress:p=>{const e=list.querySelector('[data-ens-state="'+p.id+'"]');if(e)e.textContent={rendering:'생성 중',ready:'완료',cached:'캐시 재사용',failed:'실패'}[p.state];msg((p.index+1)+' / '+p.total+' · '+p.state);}});
   result={identity:id,doc,rows:output};msg('전체 '+output.length+'트랙 생성 완료 · 믹스 및 스템 저장 가능');
  }catch(e){msg(e.message+' · 성공한 성부는 재시도 시 재사용할 수 있습니다.');}finally{setActive(false);}
 };
 q('[data-ens-cancel]').onclick=()=>{if(active){stop=true;msg('중단 요청됨 · 현재 처리 종료 후 추가 작업을 시작하지 않습니다.');controls();}};
 function readyRows(){if(!result||result.doc!==context().doc||result.identity!==currentAudio())throw Error('최신 가창 결과가 없습니다.');const latest=inputs();return latest.map((r,i)=>({...r,bytes:replacements.get(r.id)?.bytes||result.rows[i].bytes}));}
 async function process(kind){
  if(active||isLocked())return;let rows;try{rows=readyRows();}catch(e){msg(e.message);return;}
  const id=currentFull(),saved=result,b=context().backing,backing=kind==='backing'||kind==='export'?b:null;if(kind==='backing'&&!b)return;
  clearPreview();const ticket=previewTicket;stop=false;setActive(true);msg('공통 시간축 오디오 처리 중…');
  try{
   const guard=()=>!stop&&result===saved&&id===currentFull()&&ticket===previewTicket;
   if(kind==='export'){
    const outcome=await saveFile('zip','Ensemble-Logic',async()=>{
    const a=await worker(rows,{exportStems:true,backing,exportBacking:true});
    const manifest=ensembleManifest(rows,a),zip=new JSZip();zip.file('00-Ensemble-mix.wav',a.mix);zip.file('02-Tempo-map.mid',a.midi);zip.file('03-Ensemble.json',JSON.stringify(manifest,null,2));if(a.backingStem)zip.file('stems/00-Backing.wav',a.backingStem);
    for(const [i,s] of a.stems.entries())zip.file(manifest.tracks[i].stem,s.wav);
    zip.file('README.txt','J-WOO Ensemble. Import all dry stems at score start. Mix reflects gain/pan/mute/solo. Stems are dry, equal length, and include leading silence. Confirmed backing, when present, is exported as an aligned dry stem and included in the mix. Tempo MIDI is optional; meter/pickup and actual Logic alignment must be checked. See credits and terms in 03-Ensemble.json.');
    return zip.generateAsync({type:'blob',compression:'STORE'});
    },guard);msg(saveResultText(outcome));
   }else{
    const a=await worker(rows,{exportStems:false,backing});if(!guard())throw Error('설정 변경 또는 중단으로 결과를 폐기했습니다.');
    url=URL.createObjectURL(new Blob([a.mix],{type:'audio/wav'}));audio.src=url;audio.hidden=false;msg((kind==='backing'?'반주 포함 ':'')+'앙상블 믹스 준비 · '+a.activeIds.length+'개 활성 트랙');
   }
  }catch(e){msg(e.message);}finally{setActive(false);}
 }
 q('[data-ens-preview]').onclick=()=>process('preview');q('[data-ens-backing]').onclick=()=>process('backing');q('[data-ens-export]').onclick=()=>process('export');
 noteEditor=mountNoteEditor({host:root,context:baseInputs,onChange:()=>{invalidate('성부 표현 편집 변경 · 다시 생성하세요.');controls();},isLocked:()=>active||isLocked()});
 return {sync,expectedRows:inputs,audioSnapshot:()=>{if(!result||result.identity!==currentAudio()){if(replacements.size)throw Error('멀티 보컬 원음 생성 또는 복원이 필요합니다.');return [];}return inputs().map((r,i)=>({id:r.id,key:r.key,bytes:replacements.get(r.id)?.original||result.rows[i].bytes,edited:replacements.get(r.id)?.bytes||null}));},restoreAudio(rows){if(!Array.isArray(rows))throw Error('성부 음원 목록 오류');if(!rows.length)return;const expected=inputs();if(rows.length!==expected.length||expected.some(r=>!rows.some(x=>x.id===r.id&&x.key===r.key)))throw Error('성부 음원 집합 불일치');replacements.clear();const restored=expected.map(r=>{const v=rows.find(x=>x.id===r.id);if(v.edited)replacements.set(r.id,{key:r.key,original:v.bytes,bytes:v.edited});return {...r,bytes:v.bytes};});result={identity:audioIdentity(expected),doc:context().doc,rows:restored};msg('저장된 멀티 보컬 음원 복원 완료');controls();},snapshot:()=>({tracks:structuredClone(tracks),edits:tracks.length?noteEditor.snapshot():[]}),restore:({tracks:next,edits})=>{replacements.clear();tracks=structuredClone(next);serial=Math.max(serial,0,...tracks.map(t=>Number(t.id.slice(6))));invalidate('프로젝트 복원 · 가창 생성 또는 캐시 재사용');draw();if(tracks.length)noteEditor.restore(edits);else{if(edits.length)throw Error('보컬 트랙 없는 편집 데이터');noteEditor.clear();}controls();},clearCache:text=>{invalidate(text,true);noteEditor?.clear();controls();},rangeChanged:()=>{if(lastRange!==JSON.stringify(context().range)){invalidate('공통 마디 범위 또는 템포 변경 · 다시 생성하세요.');lastRange=JSON.stringify(context().range);}controls();},backingChanged:()=>{clearPreview();controls();},onClose:()=>{audio.pause();if(active){stop=true;controls();}}};
}
