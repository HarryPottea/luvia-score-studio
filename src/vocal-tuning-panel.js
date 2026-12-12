import {NEUTRAL,createTuningHistory,replaceEdits,normalizeEdits,buildControls,encodeTuneRequest,pitchDragDelta,pitchDragEdits,curveValue,pitchPenPatch} from './vocal-tuning.js';
import {validateAnalysis,midiFromHz} from './vocal-analysis.js';
import {readPcmWav} from './vocal-workflow.js';
import {createPcmPreview} from './vocal-pcm-preview.js';
import {createThreadedPcmPreview} from './vocal-pcm-threaded-preview.js';
import {sha256} from './vocal-project.js';
import {monitorPreviewWindow} from './vocal-monitor-source.js';
import {suggestVowelWindow} from './vocal-pronunciation-protection.js';
import {editorClientPoint,editorTransform,forEachVoicedRun} from './vocal-studio-view.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function mountTuningControls({host,canvas,geometry,request,available,locked,setLock,saveTuned,repaint,onSelect,onClock=()=>{},displayTimeline=()=>null,professionalDesktop=()=>false,onCommit=()=>{},liveOptions=()=>({}),onHistory=null,canUseHistory=null,deferRender=()=>false,onOutputState=()=>{},onPreparedListen=()=>false,layers=()=>({original:true,target:true,measured:true})}){
 const panel=el('section');panel.className='vw-tuning';panel.dataset.tuningPanel='';panel.hidden=true;
 const tools=el('div');tools.className='vw-tuning-tools';
 const btn=(name,id,fn)=>{const b=el('button',name);b.type='button';b.dataset.tuningAction=id;b.onclick=fn;tools.append(b);return b;};
 const toolsByMode=new Map();
 for(const [id,label] of [['smart','통합 도구'],['center','피치 이동'],['drift','드리프트'],['modulation','모듈레이션'],['pen','피치 펜']]){
  const b=btn(label,id,()=>setMode(id));if(id==='drift'||id==='modulation')b.title=label+' · 음표를 상하로 드래그 (Alt: 미세 조절)';
  toolsByMode.set(id,b);
 }
 const undo=btn('↶ 실행 취소','undo',()=>onHistory?onHistory('undo'):step('undo')),redo=btn('↷ 다시 실행','redo',()=>onHistory?onHistory('redo'):step('redo'));
 const correct=btn('악보 음정 맞춤','correct',()=>{if(!canEdit())return;try{let next=history.value;for(const i of selection){const n=mapping.notes[i];if(n.deviationCents===null)throw Error('유성음 미검출');next=replaceEdits(next,[i],{center:clamp(-n.deviationCents,-300,300)},mapping.notes.length);}commit(next);}catch(e){status.textContent=e.message;}});
 const neutral=btn('선택 초기화','reset',()=>{if(canEdit())commit(history.value.filter(x=>!selection.has(x.index)));});
 const all=btn('전체 초기화','reset-all',()=>{if(canEdit())commit([]);});
 const retry=btn('다시 처리','retry',()=>void process());
 const selectedLabel=el('output');selectedLabel.dataset.tuningSelection='';
 const fields=el('div');fields.className='vw-tuning-fields';
 const inputs=new Map();
 for(const [key,label,min,max,step,suffix] of [['center','Pitch Center',-300,300,1,' ct'],['modulation','Modulation',0,200,1,'%'],['drift','Drift',0,200,1,'%'],['formant','Formant',-3,3,.1,' st'],['gain','Gain',-12,6,.1,' dB'],['transition','경계 페이드',5,80,1,' ms']]){
  const l=el('label',label+' '),o=el('output'),i=el('input');i.type='range';i.min=min;i.max=max;i.step=step;i.dataset.tuningField=key;i.setAttribute('aria-label',label);l.append(o,i);fields.append(l);
  inputs.set(key,{i,o,suffix});i.oninput=()=>{
   o.value=i.value+suffix;
   if(!professionalDesktop()||!canEdit()||!['drift','modulation',...(liveOptions().makePreview?['formant','gain']:[])].includes(key))return;
   compareExpression(()=>replaceEdits(history.value,selection,{[key]:Number(i.value)},mapping.notes.length),key,Number(i.value));schedulePitchPaint();
  };
  i.onchange=()=>{endPitchPaint();const draft=expressionPreview;expressionPreview=null;if(!canEdit()){repaint();return;}try{
   if(draft?.key===key&&draft.value===Number(i.value))commit(draft.checked.edits,draft.checked.edits,draft.checked);
   else commit(replaceEdits(history.value,selection,{[key]:Number(i.value)},mapping.notes.length));
  }catch(e){status.textContent=e.message;sync();}repaint();};
  i.addEventListener('pointercancel',()=>{if(expressionPreview?.key===key){endPitchPaint();expressionPreview=null;if(live)sendLive(history.value);sync();repaint();}});
 }
 const dspRangePanel=el('details');dspRangePanel.dataset.tuningRange='';dspRangePanel.hidden=true;
 const dspRangeSummary=el('summary','발음 보호 · 보정 구간'),dspRangeForm=el('form');
 const rangeEdge=(caption,name)=>{const label=el('label',caption+' '),input=el('input');input.type='number';input.min='0';input.max='100';input.step='1';input.required=true;input.dataset.tuningRangeEdge=name;input.setAttribute('aria-label',caption+'(%)');label.append(input,document.createTextNode('%'));dspRangeForm.append(label);return input;};
 const rangeFrom=rangeEdge('시작','from'),rangeTo=rangeEdge('끝','to');
 const rangeApply=el('button','적용');rangeApply.type='submit';rangeApply.dataset.tuningRangeApply='';
 const rangeReset=el('button','전체 범위');rangeReset.type='button';rangeReset.dataset.tuningRangeReset='';
 const rangeSuggest=el('button','모음 구간 추천');rangeSuggest.type='button';rangeSuggest.dataset.tuningRangeSuggest='';
 const rangeEvidence=el('output');rangeEvidence.dataset.tuningRangeEvidence='';rangeEvidence.setAttribute('role','status');
 rangeSuggest.onclick=()=>{if(!canEdit()||selection.size!==1||active===null)return;try{
  const r=suggestVowelWindow(analysis,source.plan,active);
  rangeEvidence.textContent=r.status==='review'?r.lyric+' · '+r.dspRange.join('–')+'% · '+r.reason:r.reason;
  rangeEvidence.dataset.state=r.status;rangeDraft={source,active,revision};
  if(r.status==='review'){rangeFrom.value=String(r.dspRange[0]);rangeTo.value=String(r.dspRange[1]);}
 }catch(e){rangeEvidence.textContent=e.message;rangeEvidence.dataset.state='unknown';}};
 dspRangeForm.append(rangeApply,rangeReset,rangeSuggest,rangeEvidence);
 dspRangePanel.append(dspRangeSummary,dspRangeForm,el('p','선택한 음표의 0–100% 기준입니다. 구간 바깥의 피치와 음색은 원본 그대로 유지합니다. 볼륨은 별도이며, 정확한 자음 경계는 직접 확인해 주세요.'));
 dspRangeForm.onsubmit=e=>{e.preventDefault();applyDspRange([rangeFrom.valueAsNumber,rangeTo.valueAsNumber]);};
 rangeReset.onclick=()=>applyDspRange(null);
 function applyDspRange(dspRange){
  if(!liveOptions().makePreview||!canEdit()||selection.size!==1||active===null)return;
  rangeDraft=null;
  try{commit(replaceEdits(history.value,[active],{dspRange},mapping.notes.length));}catch(e){status.textContent=e.message;sync();}
 }
 const status=el('p','실제 가창 음표를 선택하고 상하로 움직이세요.');status.dataset.tuningStatus='';status.setAttribute('role','status');
 const liveStatus=el('output');liveStatus.hidden=true;liveStatus.dataset.liveAudioStatus='';liveStatus.setAttribute('role','status');
 const player=el('audio');player.controls=true;player.dataset.tuningAudio='';player.hidden=true;
 const a=btn('A 원본','original',()=>listen(false)),b=btn('B 튜닝','tuned',()=>void listenTuned()),download=btn('튜닝 WAV 저장','save',()=>{
  if(validOutput()){const c=output,s=source;void saveTuned(c.bytes,()=>source===s&&output===c&&validOutput());return;}
  if(!canPrepareOutput())return;
  const stamp=revision,s=source,current=()=>source===s&&revision===stamp;
  void saveTuned(async()=>{const c=await prepareOutput();if(!c||!current())throw Error('최신 편집이 변경됐거나 WAV 준비에 실패했습니다.');return c.bytes;},current);
 });
 const help=el('p','상하 드래그: 원본 피치 대비 이동 · Ctrl/⌘/Shift: 다중 선택 · 피치 펜: 선택 음표에 직접 곡선 그리기. 원본 WAV와 악보는 변경하지 않습니다. 가창 조건 변경 시 튜닝이 초기화됩니다.');
 help.className='vw-analysis-legend';panel.append(tools,selectedLabel,fields,dspRangePanel,status,liveStatus,player,help);host.append(panel);
 let rangeDraft=null;
 let source=null,analysis=null,mapping=null,history=null,selection=new Set(),active=null,mode='center',pending=false,revision=0,output=null,url=null,gesture=null,measured=null,target=null,expressionPreview=null,audition=null;
 let live=null,liveClosing=null,queuedLive=null,offlineBusy=false,offlineRequested=false,offlineTask=null,deferred=false,pitchRaf=0;
 function schedulePitchPaint(){if(!pitchRaf)pitchRaf=requestAnimationFrame(()=>{pitchRaf=0;repaint();});}
 function endPitchPaint(){if(pitchRaf){cancelAnimationFrame(pitchRaf);pitchRaf=0;}}
 const liveCompatible=edits=>!!liveOptions().makePreview||edits.every(({edit})=>edit.formant===0&&edit.gain===0);
 function closeLive(){
  if(queuedLive){queuedLive=null;delete panel.dataset.livePreview;liveStatus.hidden=true;}
  if(!live)return liveClosing;
  const current=live;live=null;delete panel.dataset.livePreview;liveStatus.hidden=true;
  const closing=Promise.allSettled([current.preview.close(),current.context.close()]);
  liveClosing=closing;void closing.then(()=>{if(liveClosing===closing)liveClosing=null;});
  current.clock(null);return closing;
 }
 function sendLive(edits){
  if(!live)return false;
  if(!liveCompatible(edits)){closeLive();return false;}
  if(live.edits===edits)return true;
  if(!live.preview.update(edits))return false;
  live.edits=edits;return true;
 }
 function canStartLive(allowWindow=false){
  if(!canEdit()||!liveCompatible(history.value))return false;
  if(liveOptions().makePreview){try{monitorPreviewWindow(readPcmWav(source.bytes));}catch{return false;}}
  return true;
 }
 function startLive(startAt=0,allowWindow=false,transport={}){
  const options=liveOptions();
  if(!canStartLive(allowWindow)||!professionalDesktop()||!options.enabled||displayTimeline()&&!options.makePreview)return false;
  if(liveClosing){
   if(!options.makePreview)return false;
   const waiting={source,history};queuedLive=waiting;
   panel.dataset.livePreview='starting';liveStatus.textContent='실시간 재생 준비 중…';liveStatus.hidden=false;
   void liveClosing.then(()=>{
    if(queuedLive!==waiting)return;
    queuedLive=null;
    if(waiting.source!==source||waiting.history!==history||!startLive(startAt,allowWindow,transport)){
     delete panel.dataset.livePreview;liveStatus.textContent='실시간 편집 재생을 시작할 수 없습니다.';liveStatus.hidden=false;
    }
   });
   return true;
  }
  if(live){closeLive();return false;}
  revoke();let context,preview;
  try{
   context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
   const clock=options.onClock||onClock;
   const makePreview=options.makePreview??(options.renderer?.engineOrigin?createThreadedPcmPreview:createPcmPreview);
   preview=makePreview({request,source,analysis,context,startAt,...options.renderer,...transport,
    onClock:t=>{if(live?.preview===preview)clock(t);},
    onDone:()=>{if(live?.preview===preview){closeLive();sync();}},
    onError:e=>{if(live?.preview===preview){closeLive();panel.dataset.livePreviewFailure=e.code||'error';if(Number.isInteger(e.frame))panel.dataset.livePreviewFailureFrame=String(e.frame);liveStatus.textContent=e.message;liveStatus.hidden=false;sync();}}});
   live={preview,context,clock,edits:null};sendLive(history.value);
   delete panel.dataset.livePreviewFailure;delete panel.dataset.livePreviewFailureFrame;panel.dataset.livePreview='starting';liveStatus.textContent='실시간 재생 준비 중…';liveStatus.hidden=false;
   void preview.start().then(started=>{if(live?.preview===preview&&!started){closeLive();liveStatus.textContent='실시간 편집 재생을 시작할 수 없습니다.';liveStatus.hidden=false;sync();return;}if(live?.preview===preview&&started){panel.dataset.livePreview='playing';liveStatus.textContent=preview.continuous?'연속 실시간 재생 중 · 다음 분석 구간 준비':preview.range?'실시간 구간: '+preview.range.start.toFixed(2)+'–'+preview.range.end.toFixed(2)+'초 · 범위 밖은 이동 후 다시 시작':options.makePreview?'실시간 보정 재생 중 · '+(transport.mix?'스테레오 반주':transport.playback?.loop?'구간 반복':'모노'):'실험 재생 · 48 kHz 모노 · 반복 및 탐색 미지원';}}).catch(e=>{if(live?.preview===preview){closeLive();liveStatus.textContent=e.message;liveStatus.hidden=false;sync();}});
   sync();return true;
  }catch(e){if(live?.preview===preview&&live)closeLive();else if(context)void context.close();liveStatus.textContent=e.message;liveStatus.hidden=false;return false;}
 }
 const canEdit=()=>!!source&&!!history&&available()&&!locked()&&!pending;
 const validOutput=()=>!!output&&output.revision===revision&&!!source;
 function revoke(){player.pause();player.removeAttribute('src');player.load();player.hidden=true;if(url)URL.revokeObjectURL(url);url=null;}
 function clear(){endPitchPaint();closeLive();liveStatus.hidden=true;delete panel.dataset.livePreviewFailure;delete panel.dataset.livePreviewFailureFrame;offlineRequested=false;deferred=false;revision++;delete panel.dataset.tuningSha;delete panel.dataset.expressionPreviewCents;source=analysis=mapping=history=output=measured=target=expressionPreview=audition=null;selection.clear();active=null;gesture=null;revoke();panel.hidden=true;panel.dataset.tuningState='empty';sync();}
 function bind(s,obs,map){clear();source=s;analysis=obs;mapping=map;history=createTuningHistory(map.notes.length);if(map.notes.length){selection.add(0);active=0;}panel.hidden=!available();panel.dataset.tuningState='original';status.textContent='실제 WAV 튜닝 · 원본 유지';setMode('center');sync();}
 function setMode(m){if(!toolsByMode.has(m)||gesture||(!professionalDesktop()&&(m==='drift'||m==='modulation')))return;mode=m;for(const [key,b] of toolsByMode)b.setAttribute('aria-pressed',String(m===key));panel.dataset.tuningMode=m;repaint();}
 function sync(){
  const edit=canEdit(),has=selection.size>0,values=history?.value||[],e=values.find(v=>v.index===active)?.edit||NEUTRAL;
  for(const [k,{i,o,suffix}] of inputs){i.disabled=!edit||!has;i.value=String(e[k]);o.value=i.value+suffix;}
  dspRangePanel.hidden=!liveOptions().makePreview||!has;
  rangeFrom.disabled=rangeTo.disabled=rangeApply.disabled=rangeReset.disabled=rangeSuggest.disabled=!edit||selection.size!==1;
  const [from,to]=e.dspRange??[0,100];
  if(!rangeDraft||rangeDraft.source!==source||rangeDraft.active!==active||rangeDraft.revision!==revision||selection.size!==1){rangeDraft=null;rangeEvidence.textContent='';delete rangeEvidence.dataset.state;rangeFrom.value=String(from);rangeTo.value=String(to);}
  dspRangeSummary.textContent='발음 보호 · '+(e.dspRange?from+'–'+to+'%':'전체 범위');
  selectedLabel.textContent=has?selection.size+'개 음표 선택'+(selection.size>1?' · 조절값은 활성 음표 기준':''):'음표를 선택하세요.';
  for(const [tool,button] of toolsByMode){button.disabled=!edit;if(tool==='drift'||tool==='modulation')button.hidden=!professionalDesktop();}
  correct.disabled=neutral.disabled=!edit||!has;all.disabled=!edit||!values.length;
  undo.disabled=canUseHistory?!canUseHistory('undo'):!canStep('undo');redo.disabled=canUseHistory?!canUseHistory('redo'):!canStep('redo');
  retry.disabled=!edit||!values.length||validOutput()||offlineBusy||deferred;
  a.disabled=!source||(pending&&!audition);b.disabled=(!validOutput()&&!audition&&!canPrepareOutput())||locked();download.disabled=(!validOutput()&&!canPrepareOutput())||pending||locked();
  panel.dataset.tuningEdits=String(values.length);
 }
 const expressionMode=()=>professionalDesktop()&&(['drift','modulation'].includes(mode)||!!expressionPreview);
 function compareExpression(make,key,value){
  try{
   const checked=buildControls(analysis,source.plan,make());
   let maximum=0;for(const index of selection){const {scoreStart:start,scoreEnd:end}=mapping.notes[index];const lo=Math.max(0,Math.ceil(start*100-1e-8)),hi=Math.min(analysis.frames.length,Math.ceil(end*100-1e-8));for(let i=lo;i<hi;i++)maximum=Math.max(maximum,Math.abs(checked.controls[i*5]-(target?.[i*5]??0)));}
   expressionPreview={checked,key,value,maximum};if(live)sendLive(checked.edits);
   return checked;
  }catch(e){expressionPreview=null;if(live)sendLive(history.value);status.textContent=e.message;return null;}
 }
 function select(index,multi=false,notify=true){if(!mapping?.notes[index])return;if(multi){if(selection.has(index))selection.delete(index);else selection.add(index);}else selection=new Set([index]);expressionPreview=null;active=selection.has(index)?index:selection.values().next().value??null;if(active!==null&&notify)onSelect?.(active);sync();repaint();}
 function selectMany(indices,primary,notify=true){expressionPreview=null;selection=new Set(indices.filter(i=>mapping?.notes[i]));active=selection.has(primary)?primary:selection.values().next().value??null;if(active!==null&&notify)onSelect?.(active);sync();repaint();}
 function finishEdit(checked,previewed){
  target=checked.controls;
  sendLive(previewed||history.value);
  if(deferRender()&&liveCompatible(history.value)){
   revision++;offlineRequested=false;output=measured=audition=null;deferred=!!history.value.length;
   delete panel.dataset.tuningSha;if(!live)revoke();
   panel.dataset.tuningState=deferred?'dirty':'original';
   status.textContent=deferred?'편집값 확정 · WAV는 저장 요청 때 생성됩니다.':'피치 편집 없음 · 원본 WAV 유지';
   sync();onOutputState();repaint();return;
  }
  deferred=false;
  if(live||offlineBusy){queueOffline();return;}
  void process();
 }
 function commit(next,previewed=null,prepared=null){if(!canEdit())return;try{const checked=prepared||buildControls(analysis,source.plan,next);if(!history.commit(checked.edits)){if(live&&previewed!==null)sendLive(history.value);return;}onCommit();finishEdit(checked,previewed);}catch(e){if(live)sendLive(history.value);status.textContent=e.message;sync();}}
 function shifted(delta){return delta?pitchDragEdits(history.value,selection,'center',delta,mapping.notes.length):history.value;}
 function canStep(dir){return canEdit()&&(dir==='undo'?history.canUndo:dir==='redo'&&history.canRedo);}
 function step(dir){if(!canStep(dir)||!history[dir]())return false;finishEdit(buildControls(analysis,source.plan,history.value));return true;}
 async function bounded(res){const max=120*1024*1024;const len=Number(res.headers.get('content-length')||0);if(len>max)throw Error('튜닝 WAV 크기 오류');const reader=res.body.getReader(),chunks=[];let n=0;try{for(;;){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>max){await reader.cancel();throw Error('튜닝 WAV 크기 오류');}chunks.push(r.value);}}finally{reader.releaseLock();}const out=new Uint8Array(n);let i=0;for(const c of chunks){out.set(c,i);i+=c.length;}return out;}
 function queueOffline(){
  revision++;offlineRequested=true;output=measured=audition=null;delete panel.dataset.tuningSha;
  panel.dataset.tuningState='processing';status.textContent='편집값 확정 · 저장용 WAV를 백그라운드에서 준비 중…';
  sync();repaint();kickOffline();
 }
 function canPrepareOutput(){return deferred&&!!source&&!!history?.value.length&&available();}
 function kickOffline(){
  if(!offlineTask){
   const task=drainOffline();offlineTask=task;
   void task.finally(()=>{if(offlineTask===task)offlineTask=null;});
  }
  return offlineTask;
 }
 async function prepareOutput(){
  if(!source||!history)return null;
  if(!history.value.length)return source;
  if(validOutput())return output;
  if(!canPrepareOutput())return null;
  const s=source,stamp=revision;
  if(panel.dataset.tuningState!=='processing'){
   offlineRequested=true;panel.dataset.tuningState='processing';status.textContent='현재 편집값의 WAV를 준비 중…';
   sync();onOutputState();
  }
  await kickOffline();
  return source===s&&revision===stamp&&validOutput()?output:null;
 }
 async function listenTuned(){
  if(deferRender()&&liveCompatible(history?.value||[])){if(!onPreparedListen())status.textContent='실시간 편집 재생을 시작할 수 없습니다.';return;}
  if(!validOutput()&&!audition){return;}
  listen(true);
 }
 async function drainOffline(){
  if(offlineBusy)return;offlineBusy=true;
  try{
   while(offlineRequested){
    offlineRequested=false;
    const captured=source,obs=analysis,stamp=revision,edits=history?.value;
    if(!captured||!obs||!edits)continue;
    const current=()=>stamp===revision&&source===captured;
    try{
     const res=await request('/tune',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:encodeTuneRequest(captured.bytes,obs.sourceSha256,captured.plan,edits)});
     if(!res.ok)throw Error('튜닝 처리 실패 ('+res.status+')');
     const bytes=await bounded(res);if(!current())continue;
     const p=readPcmWav(bytes),orig=readPcmWav(captured.bytes);
     if(p.frames!==orig.frames||p.rate!==orig.rate||p.channels!==1||p.bits!==16||p.format!==1)throw Error('튜닝 출력 형식 불일치');
     const digest=await sha256(bytes);if(!current())continue;
     const ar=await request('/analyze',{method:'POST',headers:{'Content-Type':'audio/wav'},body:bytes});
     if(!ar.ok)throw Error('튜닝 출력 분석 실패');
     const observation=validateAnalysis(await ar.json());if(!current())continue;
     if(observation.sourceSha256!==digest||observation.samples!==p.frames||observation.rate!==p.rate)throw Error('튜닝 출력 분석 불일치');
     output={revision:stamp,bytes,sha:digest};measured=observation;panel.dataset.tuningState='ready';panel.dataset.tuningSha=digest;
     status.textContent='튜닝 완료 · 저장 가능';
    }catch(e){if(current()){panel.dataset.tuningState='error';status.textContent=e.message;}}
    finally{if(current()){sync();onOutputState();repaint();}}
   }
  }finally{offlineBusy=false;sync();}
 }
 async function process(){
  if(!canEdit())return;
  if(canPrepareOutput()){await prepareOutput();return;}
  if(live||offlineBusy){queueOffline();return;}
  const captured=source,stamp=++revision,edits=history.value;output=measured=audition=null;delete panel.dataset.tuningSha;revoke();pending=true;panel.dataset.tuningState='processing';status.textContent='원본 WAV에서 튜닝 음원을 계산 중…';setLock(true);sync();repaint();
  try{
   const body=encodeTuneRequest(captured.bytes,analysis.sourceSha256,captured.plan,edits);
   const res=await request('/tune',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body});
   if(!res.ok)throw Error('튜닝 처리 실패 ('+res.status+') · 피치 범위 또는 클리핑을 확인하세요.');
   const bytes=await bounded(res),p=readPcmWav(bytes),original=readPcmWav(captured.bytes);
   if(p.frames!==original.frames||p.rate!==original.rate||p.channels!==1||p.bits!==16||p.format!==1)throw Error('튜닝 출력 형식 불일치');
   const digest=await sha256(bytes);
   if(stamp!==revision||source!==captured)return;
   if(professionalDesktop()){audition={revision:stamp,bytes};status.textContent='편집 음원 재생 가능 · 실제 피치곡선 확인 중…';listen(true);sync();}
   const ar=await request('/analyze',{method:'POST',headers:{'Content-Type':'audio/wav'},body:bytes});
   if(!ar.ok)throw Error('튜닝 출력 분석 실패');
   const obs=validateAnalysis(await ar.json());if(obs.sourceSha256!==digest||obs.samples!==p.frames||obs.rate!==p.rate)throw Error('튜닝 출력 분석 불일치');
   if(stamp!==revision||source!==captured)return;
   output={revision:stamp,bytes,sha:digest};measured=obs;panel.dataset.tuningState='ready';panel.dataset.tuningSha=digest;
   status.textContent='튜닝 완료 · 실제 출력 피치 확인 · AI 재생성 없음';if(!audition)listen(true);audition=null;
  }catch(e){if(stamp===revision){if(audition){audition=null;revoke();}panel.dataset.tuningState='error';status.textContent=e.message;}}
  finally{pending=false;setLock(false);sync();repaint();}
 }
 function listen(tuned){const current=validOutput()?output:audition?.revision===revision?audition:null;if(!source||tuned&&!current)return;closeLive();const bytes=tuned?current.bytes:source.bytes;revoke();url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));player.src=url;player.hidden=false;player.dataset.version=tuned?'tuned':'original';}
 function coords(e,frozen){const g=frozen?.g||geometry();if(!g)return null;const p=editorClientPoint(e,frozen?.rect||canvas.getBoundingClientRect(),{...g,height:g.height||320});return p?{g,x:p.x,y:p.y,s:p.sec,m:p.m}:null;}
 function baseMidi(n){return n.centerCents===null?n.tone:n.centerCents/100;}
 function pitchFrame(n,s){return clamp(Math.round(s*100),Math.ceil(n.scoreStart*100),Math.min(analysis.frames.length-1,Math.ceil(n.scoreEnd*100)-1));}
 function pitchAt(n,s){const h=analysis.frames[pitchFrame(n,s)]?.[0];return h?midiFromHz(h):null;}
 function point(g,p){
  const n=mapping.notes[g.index],s=g.timeline?g.timeline.sourceAt(p.s):p.s;
  if(s===null||(g.timeline&&(s<n.scoreStart||s>=n.scoreEnd)))return;
  const base=pitchAt(n,s);if(base===null)return;
  const u=clamp((s-n.scoreStart)/(n.scoreEnd-n.scoreStart),0,1),i=pitchFrame(n,s);
  // Convert an absolute pointer pitch to the custom-curve component, keeping
  // center and independent expression settings intact.
  const other=g.preserveExpression?(target?.[i*5]??0)-curveValue(g.priorCurve,u):0;
  g.points.set(Math.round(u*1000)/1000,clamp((p.m-base)*100-other,-300,300));}
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||!canEdit()||mode==='smart')return;const p=coords(e);if(!p||p.y<p.g.top||p.y>p.g.bottom||p.x<p.g.left||p.x>p.g.right)return;
  const timeline=displayTimeline(),sourceSec=timeline?timeline.sourceAt(p.s):p.s;
  if(sourceSec===null)return;
  const n=mapping.notes.find(n=>sourceSec>=n.scoreStart&&sourceSec<n.scoreEnd);if(!n||n.centerCents===null)return;
  const prior=history.value.find(v=>v.index===n.index)?.edit?.center||0;
  if(mode!=='pen'&&Math.abs(p.m-baseMidi(n)-prior/100)>Math.max(1.5,(p.g.maxMidi-p.g.minMidi)*14/(p.g.bottom-p.g.top)))return;
  e.preventDefault();if(e.ctrlKey||e.metaKey||e.shiftKey){select(n.index,true);return;}if(!selection.has(n.index))select(n.index);else{active=n.index;sync();}
  gesture={id:e.pointerId,index:n.index,m:p.m,delta:0,points:new Map(),preserveExpression:professionalDesktop(),priorCurve:history.value.find(v=>v.index===n.index)?.edit.curve||[],indices:[...selection],mode,timeline,g:p.g,rect:canvas.getBoundingClientRect(),source};if(mode==='pen')point(gesture,p);canvas.setPointerCapture(e.pointerId);repaint();
 });
 canvas.addEventListener('pointermove',e=>{if(!gesture||gesture.id!==e.pointerId)return;const p=coords(e,gesture);if(!p)return;if(gesture.mode==='pen')point(gesture,p);else{const d=pitchDragDelta(gesture.mode,p.m-gesture.m,e.altKey);
   if(d!==gesture.delta&&['drift','modulation'].includes(gesture.mode)){
    gesture.checked=null;gesture.previewed=null;
    if(d){const {mode:g,indices,index}=gesture;const old=history.value.find(v=>v.index===index)?.edit?.[g]??NEUTRAL[g];
     gesture.checked=compareExpression(()=>pitchDragEdits(history.value,indices,g,d,mapping.notes.length),g,clamp(old+d,0,200));
     gesture.previewed=gesture.checked?.edits||null;
    }else{expressionPreview=null;if(live)sendLive(history.value);}
   }else if(d!==gesture.delta&&live){
     try{gesture.previewed=d?pitchDragEdits(history.value,gesture.indices,gesture.mode,d,mapping.notes.length):history.value;sendLive(gesture.previewed);}
     catch(e){gesture.previewed=null;sendLive(history.value);status.textContent=e.message;}
   }gesture.delta=d;}if(expressionMode())schedulePitchPaint();else repaint();});
 canvas.addEventListener('pointerup',e=>{
  const g=gesture;if(!g||g.id!==e.pointerId)return;endPitchPaint();gesture=null;expressionPreview=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  if(!canEdit()||!geometry()||source!==g.source||displayTimeline()!==g.timeline||professionalDesktop()!==g.preserveExpression){if(live&&history)sendLive(history.value);repaint();return;}
  try{
   if(g.mode!=='pen'&&g.delta)commit(g.previewed||pitchDragEdits(history.value,g.indices,g.mode,g.delta,mapping.notes.length),g.previewed,g.checked);
   else if(g.mode==='pen'&&g.points.size>=2){let points=[...g.points].sort((a,b)=>a[0]-b[0]);if(points.length>64)points=Array.from({length:64},(_,i)=>points[Math.round(i*(points.length-1)/63)]);commit(replaceEdits(history.value,[g.index],pitchPenPatch(points,g.preserveExpression),mapping.notes.length));}
  }catch(e){status.textContent=e.message;}repaint();
 });
 for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{if(gesture){endPitchPaint();gesture=null;expressionPreview=null;if(live&&history)sendLive(history.value);repaint();}});
 function draw(c,g){
  if(!source||!analysis||!mapping)return;
  const axes=editorTransform(g);if(!axes)return;
  const {x,y}=axes,end=g.start+g.span,timeline=displayTimeline();
  const slices=(lo,hi)=>timeline?timeline.slices(g.start,end,lo,hi):
   [{from:Math.max(g.start,lo),to:Math.min(end,hi),x:t=>t}].filter(a=>a.to>a.from);
  c.save();c.beginPath();c.rect(g.left,g.top,g.right-g.left,g.bottom-g.top);c.clip();
  const edits=new Map(history.value.map(v=>[v.index,v.edit]));
  for(const index of selection){const n=mapping.notes[index];if(n?.voicedStart==null)continue;c.strokeStyle='#926833';c.lineWidth=1.2;const baseCenter=edits.get(n.index)?.center||0,center=clamp(baseCenter+(gesture?.mode==='center'&&gesture.indices.includes(index)?gesture.delta:0),-300,300)/100;
   const bh=g.height?(g.bottom-g.top)/(g.maxMidi-g.minMidi)*.82:16;
   for(const a of slices(n.voicedStart,n.voicedEnd)){const left=x(a.x(a.from));c.strokeRect(left,y(baseMidi(n)+center)-bh/2,Math.max(1,x(a.x(a.to))-left),bh);}
   const range=edits.get(n.index)?.dspRange;
   if(range){
    const [from,to]=range.map(v=>n.scoreStart+(n.scoreEnd-n.scoreStart)*v/100),yy=y(baseMidi(n)+center)+bh/2;
    for(const a of slices(from,to)){
     const left=x(a.x(a.from)),right=x(a.x(a.to));
     c.save();c.lineWidth=2;c.strokeStyle='#634d20';c.beginPath();c.moveTo(left,yy-4);c.lineTo(left,yy);c.lineTo(right,yy);c.lineTo(right,yy-4);c.stroke();c.restore();
    }
   }
  }
  function line(rows,color,offset){c.strokeStyle=color;c.lineWidth=1.5;c.beginPath();
   for(const a of slices(0,rows.length/100))forEachVoicedRun(rows,a.from,a.to,(i,hz,first)=>{
    const yy=y(midiFromHz(hz)+offset(i)),xx=x(a.x(i/100));if(first)c.moveTo(xx,yy);else c.lineTo(xx,yy);
   });c.stroke();
  }
  if(expressionPreview)panel.dataset.expressionPreviewCents=expressionPreview.maximum.toFixed(2);else delete panel.dataset.expressionPreviewCents;
  if(expressionMode()){
   const controls=expressionPreview?.checked.controls||target;
   line(analysis.frames,'#8e3929',i=>(controls?.[i*5]??0)/100);
  }else if(layers().target&&target&&history.value.length)line(analysis.frames,'#b17635',i=>target[i*5]/100);
  if(expressionPreview){
   const {key,value,maximum}=expressionPreview,label=key==='drift'?'드리프트':'모듈레이션';
   const effect=maximum<.5?'변화량 0.5 ct 미만':'최대 변화 '+maximum.toFixed(1)+' ct';
   c.fillStyle='#713f1a';c.font='600 12px system-ui';c.fillText(label+' '+value+'% · '+effect+' · 목표 곡선',g.left+9,g.top+17);
  }
  if(!expressionMode()&&layers().measured&&measured)line(measured.frames,'#3153a0',()=>0);
  if(gesture?.mode==='pen'){
   const n=mapping.notes[gesture.index],points=[...gesture.points].sort((a,b)=>a[0]-b[0]);c.strokeStyle='#b17635';c.beginPath();
   for(const a of slices(n.scoreStart,n.scoreEnd)){let previous=null;
    for(const [u,ct] of points){const s=n.scoreStart+u*(n.scoreEnd-n.scoreStart);if(s<a.from||s>a.to)continue;const m=pitchAt(n,s);if(m===null){previous=null;continue;}
     const lo=Math.round((previous??s)*100),hi=Math.round(s*100);
     let contiguous=previous!==null;for(let k=lo;contiguous&&k<=hi;k++)if(!analysis.frames[k]?.[0])contiguous=false;
     const other=gesture.preserveExpression?(target?.[pitchFrame(n,s)*5]??0)-curveValue(gesture.priorCurve,u):0,py=y(m+(ct+other)/100);
     if(contiguous)c.lineTo(x(a.x(s)),py);else c.moveTo(x(a.x(s)),py);previous=s;
    }
   }c.stroke();
  }
  c.restore();
 }
 for(const event of ['timeupdate','seeking','play'])player.addEventListener(event,()=>{if(!player.paused||event==='seeking')onClock(player.currentTime);});
 player.addEventListener('pause',()=>onClock(null));player.addEventListener('ended',()=>onClock(null));
 sync();return {bind,clear,startLive,seekLive:time=>live?.preview.seek?.(time)===true,stopLive:closeLive,livePlaying:()=>!!live||!!queuedLive,sync,draw,select,selectMany,selectedIndices:()=>[...selection],snapshot:()=>history?{history:history.snapshot(),output:validOutput()?{bytes:output.bytes,observed:measured}:null}:null,restore(x){if(!history)throw Error('피치 분석 필요');history.restore(x.history);target=buildControls(analysis,source.plan,history.value).controls;if(!x.output&&history.value.length&&deferRender()&&liveCompatible(history.value)){deferred=true;panel.dataset.tuningState='dirty';status.textContent='편집 이력 복원 · WAV는 저장 또는 출력 요청 때 생성됩니다.';}if(x.output){output={revision:++revision,bytes:x.output.bytes,sha:x.output.observed.sourceSha256};measured=x.output.observed;panel.dataset.tuningSha=output.sha;panel.dataset.tuningState='ready';status.textContent='저장된 피치 편집 복원';listen(true);}sync();repaint();},mode:()=>mode,expressionMode,setMode,canPrepareOutput,prepareOutput,canEdit,canStep,canStartLive,previewShift:(delta)=>{if(!live||!canEdit())return null;const edits=shifted(delta);return sendLive(edits)?edits:null;},cancelShift:()=>{if(live&&history)sendLive(history.value);},shift:(delta,previewed=null)=>{if(canEdit())commit(previewed||shifted(delta),previewed);},center:index=>history?.value.find(v=>v.index===index)?.edit.center||0,centers:()=>new Map((history?.value||[]).map(v=>[v.index,v.edit.center])),viewRevision:()=>revision,undo:()=>step('undo'),redo:()=>step('redo'),pause:()=>{closeLive();player.pause();if(gesture&&canvas.hasPointerCapture(gesture.id))canvas.releasePointerCapture(gesture.id);gesture=null;expressionPreview=null;},hasEdits:()=>!!history?.value.length,pending:()=>pending||offlineBusy,base:()=>!source||pending||offlineBusy?null:history?.value.length?(validOutput()?output:null):source};
}
