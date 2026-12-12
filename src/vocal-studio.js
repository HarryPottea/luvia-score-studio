import {createDesktopAudioArchive,encodeArchiveCheckpoint,decodeArchiveCheckpoint,readArchiveCheckpoint,writeArchiveCheckpoint} from './vocal-desktop-archive.js';
import {REGISTER_OPTIONS,registerShift,applyVocalRegister} from './vocal-register.js';
import {buildVocalPlan,buildUstx,vocalLanes,secondsAt,STYLES} from './vocal-core.js';
import JSZip from 'jszip';
import {fileSaver,canChooseLocation,saveResultText} from './file-save.js';
import {ClipCache,verifyClip} from './vocal-ensemble-core.js';
import {PROJECT_LIMIT,sha256,encodeProject,decodeProject,validateProjectForScore,historyList,historySave,historyDelete} from './vocal-project.js';
import {mountEnsemble} from './vocal-ensemble.js';
import {SESSION_LIMIT,packSession,unpackSession,validateSessionAudio,projectAudioInputs} from './vocal-session.js';
import {mountNoteEditor} from './vocal-note-editor.js';
import {mountVocalWorkspace} from './vocal-workspace.js';
import {mountAudioAnalysis} from './vocal-analysis-panel.js';
import {ScorePlanMemo} from './vocal-iteration.js';
import {mountIterationPanel} from './vocal-iteration-panel.js';
import {timelineFor,readPcmWav,renderIdentity,tempoMidi,logicManifest} from './vocal-workflow.js';
import {mountVoiceLibrary} from './voice-library.js';
import './vocal-studio.css';
import {isDesktopWorkspace,mountDesktopWorkspace} from './vocal-desktop-workspace.js';
import './vocal-desktop-workspace.css';
export function mountVocalStudio({state,scoreParts,openScore}){
  const root=document.createElement('section');root.className='jwoo-vocal';
  root.innerHTML='<button type="button" class="jwoo-vocal-launch">VOCAL STUDIO ↗</button><dialog class="jwoo-vocal-dialog" aria-labelledby="vocal-title"><div class="vocal-head"><span>J-WOO / 5.4</span><button type="button" data-close aria-label="닫기">×</button></div><h2 id="vocal-title">Vocal Studio.</h2><section class="vocal-save-settings" data-save-settings><span class="voice-library-kicker">FILE / EXPORT</span><label>저장 방식<select data-save-mode><option value="download">기본 다운로드</option><option value="choose">저장 위치 선택</option></select></label><p data-save-help>기본 다운로드는 브라우저 다운로드 목록에서 위치를 확인하세요.</p></section><p>멜로디와 가사를 그대로 부르는 순수 보컬 가이드 · 로컬 합성</p><div class="vocal-fields"><label>멜로디 파트 · 성부<select data-lane></select></label><label>가사 번호<input data-verse value="1" maxlength="12"></label><label>악보에 템포가 없을 때 BPM<input data-bpm type="number" min="20" max="400" value="120"></label><label>템포 배율 (%)<input data-tempo-scale type="number" min="50" max="200" value="100"></label><label>시작 마디<input data-from type="number" min="1" value="1"></label><label>끝 마디 (비우면 끝까지)<input data-to type="number" min="1"></label><label>가사 없는 음표<select data-missing><option value="silence">무음 (기본)</option><option value="ah">아로 가창</option></select></label><label>화음의 가창 음<select data-chord><option value="lyric-high">가사 음표 우선 · 높은 음</option><option value="highest">최고음</option><option value="lowest">최저음</option><option value="strict">단선율만 허용</option></select></label></div><div class="vocal-actions"><button type="button" data-full-range>전체 마디</button><button type="button" data-selected-range>악보에서 선택한 마디 사용</button></div><p data-range-info></p><p data-selection>원본 악보는 변경하지 않으며, 가사 없는 음표의 시간은 유지합니다.</p><hr><section class="vocal-backing"><h3>Backing / 반주</h3><label>Logic 반주 WAV (이 기기에서만 사용)<input data-backing type="file" accept=".wav,audio/wav,audio/x-wav"></label><p data-backing-info>반주 없음 · PCM WAV / 최대 160 MiB</p><label>반주 파일 시작 위치 (악보 시작 기준 초)<input data-backing-offset type="number" min="-600" max="600" step="0.001" value="0"></label><label class="vocal-check"><input type="checkbox" data-backing-confirm>현재 악보의 템포와 반주가 일치함을 확인했습니다.</label><div class="vocal-fields"><label>보컬 볼륨 (%)<input data-vocal-gain type="number" min="0" max="100" value="80"></label><label>반주 볼륨 (%)<input data-backing-gain type="number" min="0" max="100" value="65"></label></div><p>반주 자동 타임 스트레치는 하지 않습니다. 템포가 변경되면 일치 여부를 다시 확인하세요.</p></section><hr><p data-engine>로컬 엔진 설치 확인 중…</p><a data-install href="https://github.com/HarryPottea/luvia-score-studio/blob/main/docs/J-WOO-5.2-INSTALL.md" target="_blank" rel="noopener noreferrer" hidden>PC/Mac 엔진 개발본 · 설치 안내</a><button type="button" data-pair>이 컴퓨터에서 연결 승인</button><button type="button" data-disconnect>연결 해제</button><details><summary>고급 · 수동 연결</summary><label>로컬 엔진 접근 키<input data-token type="password" autocomplete="off" placeholder="로컬 엔진에서 설정한 키"></label><button type="button" data-connect>엔진 연결 · 설치 보컬 검색</button></details><div class="vocal-fields"><label>보컬 성별<select data-gender><option value="여성">여성</option><option value="남성">남성</option></select></label><label>보컬<select data-model disabled></select></label><label>가창 음역<select data-register></select><output data-register-info>원본 악보 유지</output></label><label>가창 스타일<select data-style><option value="neutral">기본</option><option value="musical">뮤지컬</option><option value="soft">부드럽게</option><option value="sad">슬프게</option><option value="strong">힘 있게</option></select></label></div><p data-voice-hint>설치된 모델만 선택할 수 있습니다.</p><div data-expression></div><p data-credit></p><div class="vocal-actions"><button data-render type="button" disabled>보컬 WAV 생성</button><button data-project type="button" disabled>OpenUtau 프로젝트 저장</button></div><p role="status" aria-live="polite" data-status>로컬 엔진을 연결해 주세요. 설치된 모델만 표시합니다.</p><audio data-vocal-audio controls hidden></audio><div data-position></div><div class="vocal-actions" data-preview-actions hidden><button type="button" data-vocal-preview>보컬만 듣기</button><button type="button" data-mix-preview>반주와 함께 듣기</button></div><button type="button" data-download hidden>구간 순수 보컬 WAV 저장</button><button type="button" data-midi disabled>템포 MIDI 저장</button><button type="button" data-logic disabled>Logic Pro용 정렬 패키지 저장</button><p data-logic-info>악보 시작점 기준 무음 패딩 WAV, 템포 MIDI, 정렬 정보가 ZIP에 포함됩니다.</p><a href="https://chiaki.ch/en/character/chiaki" target="_blank" rel="noopener noreferrer">Chiaki 공식 모델 및 사용권 ↗</a></dialog>';
  document.querySelector('.preview-toolbar')?.append(root);
  const q=s=>root.querySelector(s),dialog=q('dialog'),audio=q('[data-vocal-audio]'),modelSel=q('[data-model]'),lane=q('[data-lane]'),status=q('[data-status]');
  const nativeDesktop=window.jwooDesktop?.active===true&&isDesktopWorkspace(location.href);
  const chooseOption=q('[data-save-mode] option[value=choose]');chooseOption.disabled=!canChooseLocation();
  q('[data-save-help]').textContent=canChooseLocation()?'저장 위치 선택 시 OS 저장 창에서 폴더와 이름을 지정합니다. 기본 다운로드는 브라우저 목록에서 Finder·탐색기 열기를 이용하세요.':'이 브라우저에서는 기본 다운로드를 사용합니다. 브라우저 다운로드 목록에서 Finder·탐색기 열기를 이용하세요.';
  let desktopWorkspace=null,analysisPanel=null,analysisSupported=false,tuningSupported=false,timingSupported=false,livePitchSupported=false,preparedFactory=null,review=null,workspace=null,noteEditor=null,ensemble=null,ensembleLock=false,lockSnapshot=[],projectPanel=null,projectBusy=false,voiceLibrary=null,libraryBusy=false,managedSupported=false,engineAuthorized=false,connectionEpoch=0,revocableSession=false,engineInstance=null,probeTimer=null,probeRunning=false,pairingNow=false,connecting=false;
  const desktopArchive=createDesktopAudioArchive();let archivePreviewUrl=null,archiveCheckpointStatus='로컬 체크포인트 미확인';const retiredResults=new WeakSet();
  const singleCache=new ClipCache(128*1024*1024),audioLibrary=new Map(),planMemo=new ScorePlanMemo(buildVocalPlan);
  const scoreSource=()=>state.doc?new XMLSerializer().serializeToString(state.doc):'';
  let models=[],url=null,previewUrl=null,renderPlan=null,busy=false,exporting=false,result=null,backing=null,backingLoad=0,seenDoc=state.doc,seenFilename=state.filename;const KEY='jwoo-vocal-pair-v1';try{q('[data-token]').value=localStorage.getItem(KEY)||'';}catch{}
  if(nativeDesktop){q('[data-token]').value='desktop-window';q('[data-pair]').hidden=true;q('[data-disconnect]').hidden=true;q('[data-token]').closest('details').hidden=true;q('[data-save-mode]').value='download';q('[data-save-help]').textContent='저장 시 운영체제의 파일 저장 창이 열립니다.';}
  const beta=location.origin==='http://127.0.0.1:19472';
  const host='http://127.0.0.1:'+(beta?'19473':'19470');
  if(beta){q('.vocal-head span').textContent='J-WOO / 05 BETA';q('[data-voice-hint]').textContent='테스트 전용 · 공식 모델만 등록하세요.';q('[data-install]').textContent='Beta 실행 창 및 설치 안내';}
  const controls=[['power','발성 강도',-100,100,'tenc',0],['breath','호흡감',-100,100,'brec',0],['expression','피치 표현',0,100,'pexp',100],['vibrato','비브라토',0,100,'vibrato',0]];
  const exp=q('[data-expression]');
  for(const [key,label,min,max] of controls){const l=document.createElement('label');l.textContent=label+' ';const out=document.createElement('output');const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.dataset.key=key;input.addEventListener('input',()=>out.textContent=input.value);l.append(out,input);exp.append(l);}
  function message(t){status.textContent=t;}
  function preserveBeforeReset(captured,view){
    if(!isDesktopWorkspace(location.href)||!captured||retiredResults.has(captured))return;
    const {edited=false,snapshot=null,latest=null}=view||{};
    desktopArchive.preserve({...captured,title:captured.scoreTitle||state.filename||'이전 가창'},snapshot,latest,edited);
    retiredResults.add(captured);archiveCheckpointStatus='현재 보관함 변경됨 · 로컬 저장 전';
  }
  function clearAudio(){
    if(result)preserveBeforeReset(result,analysisPanel?.retirementSnapshot());
    analysisPanel?.clear();
    audio.pause();audio.hidden=true;audio.removeAttribute('src');audio.load();q('[data-download]').hidden=true;q('[data-download]').removeAttribute('href');q('[data-position]').textContent='';
    if(url)URL.revokeObjectURL(url);if(previewUrl)URL.revokeObjectURL(previewUrl);url=null;previewUrl=null;renderPlan=null;result=null;
    q('[data-preview-actions]').hidden=true;q('[data-logic]').disabled=true;q('[data-midi]').disabled=true;
  }
  function invalidate(reason){if(result||busy){clearAudio();message((reason||'가창 조건이 변경되었습니다. 다시 생성해 주세요.')+(isDesktopWorkspace(location.href)&&desktopArchive.list().length?' · 이전 음원은 프로젝트의 보호 보관함에 있습니다.':''));}}
  function validResult(r=result){if(!r||r.doc!==state.doc)return false;try{return renderIdentity(getInputs())===r.identity;}catch{return false;}}
  function latestResult(){return validResult()?analysisPanel?analysisPanel.latest():result:null;}
  function latestGuard(captured,latest){return result===captured&&validResult()&&latestResult()===latest;}
  function canUseLatest(){return !!latestResult()||validResult()&&!!analysisPanel?.canPrepareLatest();}
  function outputTicket(){
    if(!canUseLatest())return null;
    const captured=result,rev=analysisPanel?.outputRevision();
    let latest=latestResult();
    const current=()=>result===captured&&validResult()&&analysisPanel?.outputRevision()===rev&&(!latest||latestGuard(captured,latest));
    async function provide(){
      if(!current())throw Error('편집값이 바뀌었습니다. 다시 실행해 주세요.');
      if(!latest)latest=await analysisPanel?.prepareLatest();
      if(!latest||!current())throw Error('최신 편집 WAV를 준비하지 못했습니다. 다시 실행해 주세요.');
      return latest;
    }
    return {captured,current,provide};
  }
  function buttons(){analysisPanel?.sync();review?.sync();workspace?.sync();voiceLibrary?.sync();noteEditor?.sync();ensemble?.sync();projectPanel?.sync();q('[data-render]').disabled=busy||exporting||projectBusy||libraryBusy||!currentModel();q('[data-logic]').disabled=busy||exporting||projectBusy||libraryBusy||!canUseLatest();q('[data-midi]').disabled=busy||exporting||projectBusy||libraryBusy||!result;q('[data-download]').disabled=busy||exporting||projectBusy||libraryBusy||!canUseLatest();q('[data-save-mode]').disabled=busy||exporting||projectBusy||libraryBusy;q('[data-mix-preview]').disabled=busy||exporting||projectBusy||!canUseLatest()||!backing||!q('[data-backing-confirm]').checked;q('[data-vocal-preview]').disabled=!canUseLatest()||exporting||projectBusy;const aligned=q('[data-aligned-wav]');if(aligned)aligned.disabled=busy||exporting||projectBusy||libraryBusy||!canUseLatest();}
  function showVocal(bytes=result?.bytes){if(!result||!bytes)return;audio.pause();if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}if(bytes===result.bytes)audio.src=url;else{previewUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));audio.src=previewUrl;}audio.hidden=false;}
  function workerJob(kind,args){return new Promise((resolve,reject)=>{const w=new Worker(new URL('./vocal-workflow-worker.js',import.meta.url),{type:'module'});const finish=(fn,v)=>{clearTimeout(timer);w.terminate();fn(v);};const timer=setTimeout(()=>finish(reject,Error('오디오 처리 시간 한도 초과')),120000);w.onmessage=e=>e.data.ok?finish(resolve,e.data.result):finish(reject,Error(e.data.error));w.onerror=()=>finish(reject,Error('오디오 처리 실패'));w.onmessageerror=()=>finish(reject,Error('오디오 데이터 처리 실패'));w.postMessage({kind,args});});}
  function currentModel(){return engineAuthorized?models.find(m=>m.id===modelSel.value):undefined;}
  function syncStyle(){noteEditor?.sync();ensemble?.sync();const m=currentModel(),s=STYLES[q('[data-style]').value];for(const [key,,, ,cap,neutral] of controls){const i=exp.querySelector('[data-key="'+key+'"]');i.disabled=busy||projectBusy||!m?.expressions.includes(cap);i.value=!m?.expressions.includes(cap)?neutral:s[key];i.previousElementSibling.textContent=i.value;}q('[data-credit]').textContent=m?(m.credit.startsWith('Vocal: ')?m.credit:'Vocal: '+m.credit)+' · '+m.gender+' · '+m.termsUrl+(m.usageScope==='private-noncommercial'?' · 비상업적 개인 사용 전용':''):'';q('[data-render]').disabled=busy||projectBusy||libraryBusy||!m;q('[data-project]').disabled=busy||projectBusy||libraryBusy||!m;workspace?.sync();review?.sync();analysisPanel?.sync();}
  function refreshLanes(){const previous=lane.value;lane.replaceChildren();const names=new Map(scoreParts().map(p=>[p.id,p.name]));for(const x of vocalLanes(state.doc)){const o=document.createElement('option');o.value=JSON.stringify(x);o.textContent=(names.get(x.partId)||x.partId)+' / 성부 '+x.voice+' / 오선 '+x.staff;lane.append(o);}if([...lane.options].some(o=>o.value===previous))lane.value=previous;ensemble?.sync();}
  q('.jwoo-vocal-launch').onclick=()=>{refreshLanes();if(!lane.options.length){message('먼저 가사가 있는 멜로디 악보를 열어 주세요.');}dialog.showModal();workspace?.open();analysisPanel?.sync();voiceLibrary?.open();void probe();clearInterval(probeTimer);probeTimer=setInterval(()=>{if(dialog.open)void probe();},5000);};
  q('[data-close]').onclick=()=>{audio.pause();dialog.close();};
  async function request(path,options={}){const key=nativeDesktop?'desktop-window':q('[data-token]').value.trim();if(!key)throw Error('로컬 엔진 접근 키를 입력하세요.');return fetch(host+path,{...options,headers:{Authorization:'Bearer '+key,...options.headers},cache:'no-store',credentials:'omit',redirect:'error',signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(135000)]):AbortSignal.timeout(path==='/render'?600000:path==='/session'?5000:135000)});}
  q('[data-connect]').onclick=async()=>{if(busy||exporting||projectBusy||connecting)return;connecting=true;const ticket=++connectionEpoch;engineAuthorized=false;voiceLibrary?.connect(managedSupported,false);singleCache.clear();audioLibrary.clear();review?.clear();ensemble?.clearCache('엔진 연결 정보를 새로 확인합니다.');noteEditor?.clear();clearAudio();models=[];modelSel.replaceChildren();modelSel.disabled=true;syncStyle();try{const r=await request('/voices');if(!r.ok){if(r.status===401&&revocableSession&&ticket===connectionEpoch){clearConnection('연결 승인이 만료되었거나 해제되었습니다. 다시 연결을 승인해 주세요.');return;}throw Error('연결 실패 ('+r.status+')');}const data=await r.json();if(ticket!==connectionEpoch)return;models=data.voices.filter(v=>v&&typeof v.id==='string'&&Array.isArray(v.expressions));engineAuthorized=true;fillModels();voiceLibrary?.connect(managedSupported,true);message(models.length?'설치 보컬 '+models.length+'종 확인 (남성 '+models.filter(m=>m.gender==='남성').length+' / 여성 '+models.filter(m=>m.gender==='여성').length+') · 실제 가창 검증 필요':'사용 가능한 한국어 DiffSinger 보컬이 없습니다.');}catch(e){if(ticket===connectionEpoch){voiceLibrary?.connect(managedSupported,false);message('로컬 엔진 연결 실패: '+e.message);}}finally{connecting=false;}if(ticket===connectionEpoch)syncStyle();};
  async function probe(){if(probeRunning||pairingNow||connecting||busy||exporting||projectBusy)return;probeRunning=true;let ticket=connectionEpoch;try{const r=await fetch(host+'/health',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(2500)});if(!r.ok)throw Error('not ready');const h=await r.json();if(ticket!==connectionEpoch||connecting||pairingNow)return;if(h.engine!=='jwoo-vocal')throw Error('unknown engine');const changedInstance=typeof h.instanceId==='string'&&engineInstance!==null&&engineInstance!==h.instanceId;engineInstance=h.instanceId??null;revocableSession=h.revocableSession===true;const capabilityChanged=managedSupported!==(h.managedInstall===true)||changedInstance;managedSupported=h.managedInstall===true;analysisSupported=h.audioAnalysis===true;tuningSupported=h.audioTuning===true;timingSupported=h.audioTiming===true;livePitchSupported=h.livePitchPreview===true;preparedFactory=null;
   if(__JWOO_PREPARED_PREVIEW__&&nativeDesktop&&h.livePreparedPreview===true){
    preparedFactory=(await import('jwoo-prepared-preview-runtime')).createPreparedDesktopPreview;
    if(ticket!==connectionEpoch||connecting||pairingNow){preparedFactory=null;return;}
   }
   analysisPanel?.sync();q('[data-engine]').textContent='로컬 엔진 감지됨';q('[data-install]').hidden=true;q('[data-pair]').disabled=!h.pairing;if((nativeDesktop||q('[data-token]').value)&&(!engineAuthorized||capabilityChanged||(!managedSupported&&!models.length))){await q('[data-connect]').onclick();ticket=connectionEpoch;}else if(capabilityChanged||!engineAuthorized)voiceLibrary?.connect(managedSupported,engineAuthorized);if(revocableSession&&engineAuthorized&&(nativeDesktop||q('[data-token]').value)){const a=await request('/session');if(ticket!==connectionEpoch||connecting||pairingNow)return;if(a.status===401){clearConnection('연결 승인이 만료되었거나 해제되었습니다. 다시 연결을 승인해 주세요.');}else if(!a.ok)throw Error('session unavailable');}}catch{if(ticket!==connectionEpoch||connecting||pairingNow)return;managedSupported=false;analysisSupported=false;tuningSupported=false;timingSupported=false;livePitchSupported=false;preparedFactory=null;engineAuthorized=false;++connectionEpoch;voiceLibrary?.connect(false,false);if(!busy&&!projectBusy){singleCache.clear();audioLibrary.clear();review?.clear();ensemble?.clearCache('엔진이 감지되지 않았습니다.');models=[];modelSel.replaceChildren();modelSel.disabled=true;clearAudio();syncStyle();}q('[data-engine]').textContent='엔진이 감지되지 않았습니다. 설치·실행 또는 브라우저의 로컬 네트워크 권한을 확인해 주세요.';q('[data-install]').hidden=false;q('[data-pair]').disabled=true;}finally{probeRunning=false;}}
  q('[data-pair]').onclick=async()=>{if(pairingNow)return;pairingNow=true;q('[data-pair]').disabled=true;try{const r=await fetch(host+'/pair',{method:'POST',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(65000)});if(!r.ok)throw Error('컴퓨터 연결 승인이 필요합니다.');const a=await r.json();if(typeof a.key!=='string'||a.key.length<24)throw Error('잘못된 응답');q('[data-token]').value=a.key;try{localStorage.setItem(KEY,a.key);}catch{}await q('[data-connect]').onclick();}catch(e){message(e.message);}finally{pairingNow=false;q('[data-pair]').disabled=false;}};
  function clearConnection(reason){++connectionEpoch;engineAuthorized=false;voiceLibrary?.connect(managedSupported,false);if(!nativeDesktop)try{localStorage.removeItem(KEY);}catch{}q('[data-token]').value=nativeDesktop?'desktop-window':'';singleCache.clear();audioLibrary.clear();review?.clear();ensemble?.clearCache('엔진 연결이 해제되었습니다.');models=[];modelSel.replaceChildren();modelSel.disabled=true;clearAudio();syncStyle();message(reason);}
  q('[data-disconnect]').onclick=async()=>{if(busy||exporting||projectBusy||(revocableSession&&libraryBusy)){message('진행 중인 작업을 완료하거나 취소한 후 연결을 해제해 주세요.');return;}if(revocableSession&&q('[data-token]').value){try{const r=await request('/disconnect',{method:'POST'});if(!r.ok&&r.status!==401){message('엔진 연결 해제 실패 · 진행 중인 작업을 확인해 주세요.');return;}clearConnection('엔진 연결 권한을 해제했습니다.');}catch{message('엔진 연결 해제 확인 실패 · 엔진을 연결한 후 다시 시도해 주세요.');}}else clearConnection('이 브라우저의 연결 정보를 삭제했습니다.');};
  function fillModels(){const previous=modelSel.value;modelSel.replaceChildren();const gender=q('[data-gender]').value;const matching=models.filter(m=>m.gender===gender);for(const m of matching){const o=document.createElement('option');o.value=m.id;o.textContent=m.label;modelSel.append(o);}if(matching.some(m=>m.id===previous))modelSel.value=previous;modelSel.disabled=!matching.length;q('[data-voice-hint]').textContent=matching.length?gender+' 보컬 '+matching.length+'종 설치됨':gender+' 보컬 미설치 · '+(managedSupported?'Voice Library에서 설치 가능 여부를 확인해 주세요.':(beta?'Beta의 Register-Voice-Beta.cmd':'로컬 Add-Voice 설치 도구')+'에서 공식 모델을 등록해 주세요.');syncStyle();}
  q('[data-gender]').onchange=()=>{if(!busy)fillModels();};
  modelSel.onchange=syncStyle;q('[data-style]').onchange=syncStyle;
  for(const [value,label] of REGISTER_OPTIONS)q('[data-register]').add(new Option(label,value));q('[data-register]').value='auto';
  function getScorePlan(){if(!lane.value||!state.doc)throw Error('멜로디 악보를 먼저 열어 주세요.');const selected=JSON.parse(lane.value);const plan=planMemo.get(state.doc,scoreSource(),{...selected,lyricVerse:q('[data-verse]').value,defaultBpm:Number(q('[data-bpm]').value),tempoScale:Number(q('[data-tempo-scale]').value),startMeasure:Number(q('[data-from]').value),endMeasure:q('[data-to]').value?Number(q('[data-to]').value):null,chordMode:q('[data-chord]').value,missingLyric:q('[data-missing]').value});return plan;}
  function getInputs(withEdits=true){const model=currentModel();if(!model)throw Error('보컬을 선택해 주세요.');const style=Object.fromEntries(controls.map(([key])=>[key,Number(exp.querySelector('[data-key="'+key+'"]').value)]));const plan=getScorePlan();const s=plan.selection;q('[data-selection]').textContent='가창 음표 '+plan.notes.length+'개 · 무음 '+s.skipped+'개 · 아 '+s.filled+'개 · 화음 선택 '+s.chords+'곳'+(s.sharedLyrics?' · 공유 가사 '+s.sharedLyrics+'곳':'');const t=timelineFor(plan);q('[data-range-info]').textContent=plan.startMeasure+'–'+(plan.startMeasure+plan.measures.length-1)+'마디 · 악보 시작 후 '+t.offsetSeconds.toFixed(3)+'초 · 구간 '+t.clipSeconds.toFixed(3)+'초';const mode=q('[data-register]').value,shift=registerShift(plan,model,mode);q('[data-register-info]').textContent='가창 '+(shift>0?'+':'')+shift+' 반음 · 원본 악보 유지';return {plan:withEdits?applyVocalRegister(noteEditor?noteEditor.apply(plan,model,'single'):plan,model,String(shift)):plan,model,style};}
  function saveFile(kind,suffix,produce,guard=()=>true,title=state.filename||'J-WOO'){return fileSaver.save({title,kind,suffix,produce,guard,mode:q('[data-save-mode]').value});}
  async function saveSingle(kind,suffix,produce,guard=()=>true,title=state.filename||'J-WOO',report=message){if(busy||exporting||projectBusy||libraryBusy)return;exporting=true;buttons();try{report(saveResultText(await saveFile(kind,suffix,produce,guard,title)));}finally{exporting=false;buttons();}}
  q('[data-project]').onclick=()=>{try{const {plan,model,style}=getInputs(),doc=state.doc,id=renderIdentity({plan,model,style});void saveSingle('ustx','vocal',()=>buildUstx(plan,model,style),()=>doc===state.doc&&id===renderIdentity(getInputs()));}catch(e){message(e.message);}};
  q('[data-full-range]').onclick=()=>{q('[data-from]').value='1';q('[data-to]').value='';invalidate();ensemble?.rangeChanged();buttons();};
  q('[data-selected-range]').onclick=()=>{
    const chips=[...document.querySelectorAll('#jwoo-bar-strip .jwoo-bar-chip')],indices=chips.map((c,i)=>c.classList.contains('is-selected')?i+1:0).filter(Boolean);
    if(!indices.length){message('악보에서 마디 또는 구간을 먼저 선택하세요.');return;}
    q('[data-from]').value=String(indices[0]);q('[data-to]').value=String(indices.at(-1));invalidate();ensemble?.rangeChanged();buttons();message('선택 마디 범위를 적용했습니다.');
  };
  const renderFields='[data-lane],[data-verse],[data-bpm],[data-tempo-scale],[data-from],[data-to],[data-missing],[data-chord],[data-gender],[data-model],[data-register],[data-style],[data-key]';
  function settingsChanged(e){
    if(e.target.matches('[data-bpm],[data-tempo-scale],[data-from],[data-to]'))ensemble?.rangeChanged();
    if(e.target.matches('[data-backing-offset],[data-vocal-gain],[data-backing-gain],[data-backing-confirm]'))ensemble?.backingChanged();
    if(e.target.matches(renderFields)){invalidate();if(e.target.matches('[data-bpm],[data-tempo-scale]')){q('[data-backing-confirm]').checked=false;}buttons();}
    if(e.target.matches('[data-backing-offset],[data-vocal-gain],[data-backing-gain],[data-backing-confirm]')){analysisPanel?.pauseTuning();showVocal();buttons();}
  }
  dialog.addEventListener('input',settingsChanged);dialog.addEventListener('change',settingsChanged);
  document.addEventListener('jwoo:score-updated',()=>{
    noteEditor?.sync();ensemble?.sync();workspace?.sync();review?.sync();
    if(state.doc===seenDoc&&state.filename===seenFilename){if(result&&!validResult()){invalidate('악보가 변경되었습니다. 새 가창을 생성해 주세요.');buttons();}return;}
    if(state.filename!==seenFilename){noteEditor?.clear();backingLoad++;backing=null;q('[data-backing]').value='';q('[data-backing-info]').textContent='반주 없음';}
    seenDoc=state.doc;seenFilename=state.filename;refreshLanes();q('[data-backing-confirm]').checked=false;invalidate('악보가 변경되었습니다. 새 가창을 생성해 주세요.');buttons();
  });
  q('[data-backing]').onchange=async()=>{
    const ticket=++backingLoad,file=q('[data-backing]').files?.[0];backing=null;analysisPanel?.pauseTuning();ensemble?.backingChanged();q('[data-backing-confirm]').checked=false;showVocal();buttons();
    if(!file){q('[data-backing-info]').textContent='반주 없음';return;}
    try{if(file.size>160*1024*1024)throw Error('반주 WAV 최대 160 MiB');
      const bytes=new Uint8Array(await file.arrayBuffer());const info=readPcmWav(bytes);if(ticket!==backingLoad)return;
      backing={bytes,name:file.name,seconds:info.seconds,rate:info.rate,channels:info.channels};
      ensemble?.backingChanged();q('[data-backing-info]').textContent=file.name+' · '+info.seconds.toFixed(3)+'초 · '+info.rate+' Hz · '+info.channels+'ch';
    }catch(e){if(ticket===backingLoad)q('[data-backing-info]').textContent='반주 불러오기 실패: '+e.message;}buttons();
  };
  q('[data-render]').onclick=async()=>{
    if(busy||exporting||projectBusy||libraryBusy)return;
    if(isDesktopWorkspace(location.href)&&!desktopArchive.canReplace(!!result&&!!analysisPanel?.hasAudioEdits())){message('보호 음원 보관함을 먼저 확인하세요. 저장 후 명시적으로 해제해야 새 가창을 생성할 수 있습니다.');return;}
    try{
      const started=performance.now();
      const inputs=getInputs(),{plan,model,style}=inputs,doc=state.doc,identity=renderIdentity(inputs);
      clearAudio();review?.stop();busy=true;review?.sync();workspace?.sync();noteEditor?.sync();ensemble?.sync();
      for(const el of dialog.querySelectorAll(renderFields))el.disabled=true;
      q('[data-disconnect]').disabled=true;q('[data-render]').disabled=true;q('[data-project]').disabled=true;
      message('로컬 AI 엔진에 보컬 생성 요청 중…');
      let bytes=singleCache.get(identity),reused=!!bytes;
      if(!bytes){
        const r=await request('/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan,modelId:model.id,style})});
        if(!r.ok)throw Error('렌더 실패 ('+r.status+'). 로컬 엔진 로그를 확인해 주세요.');
        bytes=await boundedAudio(r);verifyClip(bytes,plan);
      }
      if(doc!==state.doc||identity!==renderIdentity(getInputs()))throw Error('생성 도중 악보 또는 설정이 변경되어 결과를 폐기했습니다.');
      if(!reused&&bytes.byteLength<=singleCache.limit){singleCache.set(identity,bytes);audioLibrary.set(identity,{title:state.filename||'악보',model:model.label,credit:model.credit,range:plan.startMeasure+'–'+(plan.startMeasure+plan.measures.length-1),savedAt:new Date().toISOString()});for(const k of audioLibrary.keys())if(!singleCache.items.has(k))audioLibrary.delete(k);}
      const wav=new Blob([bytes],{type:'audio/wav'});
      result={bytes,plan,model,style,identity,doc};url=URL.createObjectURL(wav);renderPlan=plan;audio.src=url;audio.hidden=false;
      q('[data-download]').hidden=false;q('[data-download]').textContent='최신 구간 보컬 WAV 저장';
      q('[data-preview-actions]').hidden=false;
      message((reused?'캐시 재사용 · ':'보컬 WAV 반환 완료 · ')+((performance.now()-started)/1000).toFixed(2)+'초 · Vocal: '+model.credit+' · 청취 및 Logic 동기화를 확인하세요.');
    }catch(e){clearAudio();message(e.message);}finally{
      busy=false;for(const el of dialog.querySelectorAll(renderFields))el.disabled=false;
      modelSel.disabled=!modelSel.options.length;const m=currentModel();for(const [key,,,,cap] of controls)exp.querySelector('[data-key="'+key+'"]').disabled=!m?.expressions.includes(cap);
      q('[data-disconnect]').disabled=false;q('[data-render]').disabled=!m;q('[data-project]').disabled=!m;buttons();
      if(validResult()&&dialog.open)desktopWorkspace?.analyzeNew();
    }
  };
  q('[data-download]').onclick=()=>{const ticket=outputTicket();if(!ticket){message('최신 편집 결과를 먼저 처리하세요.');buttons();return;}void saveSingle('wav','vocal-guide',async()=>(await ticket.provide()).bytes,ticket.current);};
  q('[data-midi]').onclick=()=>{if(!validResult())return;const captured=result;void saveSingle('midi','tempo-map',()=>tempoMidi(captured.plan),()=>result===captured&&validResult());};
  q('[data-vocal-preview]').onclick=async()=>{if(analysisPanel?.canPreparedListen()){analysisPanel.previewPrepared({at:0,loop:false});return;}if(analysisPanel?.canPrepareLatest()){message('실제 가창 화면에서 실시간 미리듣기를 시작해 주세요. 저장용 WAV는 자동 생성하지 않았습니다.');return;}const ticket=outputTicket();if(!ticket)return;try{const latest=await ticket.provide();if(ticket.current()){showVocal(latest.bytes);message('최신 보컬 단독 미리 듣기');}}catch(e){message(e.message);}};
  q('[data-mix-preview]').onclick=async()=>{
    if(projectBusy||exporting||!canUseLatest()||!backing||!q('[data-backing-confirm]').checked)return;
    const ticket=outputTicket(),captured=ticket.captured,b=backing,options={backingOffset:Number(q('[data-backing-offset]').value),vocalGain:Number(q('[data-vocal-gain]').value)/100,backingGain:Number(q('[data-backing-gain]').value)/100};
    if(analysisPanel?.canPreparedListen()){if(analysisPanel.previewPrepared({at:0,loop:false,mix:{bytes:b.bytes,...options}}))message('보컬 + 반주 실시간 재생 · 원본 시간축 유지 · 보수적 피크 보호');return;}
    if(analysisPanel?.canPrepareLatest()){message('실제 가창 화면에서 실시간 반주 재생을 시작해 주세요. 저장용 WAV는 자동 생성하지 않았습니다.');return;}
    exporting=true;buttons();message('반주와 보컬을 같은 시간축으로 합치는 중…');
    try{
      const latest=await ticket.provide(),mix=await workerJob('mix',[latest.bytes,b.bytes,captured.plan,options]);
      if(!latestGuard(captured,latest)||backing!==b||!q('[data-backing-confirm]').checked||options.backingOffset!==Number(q('[data-backing-offset]').value)||options.vocalGain!==Number(q('[data-vocal-gain]').value)/100||options.backingGain!==Number(q('[data-backing-gain]').value)/100)throw Error('반주 설정이 변경되어 미리듣기 결과를 폐기했습니다.');
      showVocal();previewUrl=URL.createObjectURL(new Blob([mix.wav],{type:'audio/wav'}));audio.src=previewUrl;
      message('보컬 + 반주 미리 듣기 · 클리핑 보호 '+(mix.peakReduction*100).toFixed(0)+'% · 자동 시간 늘이기 없음');
    }catch(e){message(e.message);}finally{exporting=false;buttons();}
  };
  q('[data-logic]').onclick=async()=>{
    if(busy||projectBusy||exporting||libraryBusy)return;
    const ticket=outputTicket();if(!ticket)return;const captured=ticket.captured;exporting=true;buttons();message('Logic용 최신 정렬 WAV와 템포 MIDI를 만드는 중…');
    try{
      const outcome=await saveFile('zip','Logic-guide',async()=>{
      const latest=await ticket.provide(),aligned=await workerJob('aligned',[latest.bytes,captured.plan]);
      const manifest={...logicManifest(captured.plan,captured.model,captured.style,aligned),revision:{sourceSha256:await sha256(captured.bytes),outputSha256:await sha256(latest.bytes),alignedSha256:await sha256(aligned.wav),edited:latest.bytes!==captured.bytes}};
      const zip=new JSZip();zip.file('01-Vocal-from-score-start.wav',aligned.wav);
      zip.file('02-Tempo-map.mid',tempoMidi(captured.plan));zip.file('03-Timeline.json',JSON.stringify(manifest,null,2));
      zip.file('README.txt','J-WOO / Vocal: '+captured.model.credit+'\\nModel terms: '+captured.model.termsUrl+'\\nImport the aligned WAV at score start (usually bar 1, beat 1). Do not add the clip offset again.\\nKeep your existing tempo map if it matches. Optional MIDI contains tempo events, not notes or time signatures. Check pickups and meter manually.\\nNo backing audio included. No Flex/time stretch was applied. Audition and actual Logic alignment must be checked.\\n');
      const blob=await zip.generateAsync({type:'blob',compression:'STORE'});
      return blob;
      },ticket.current);message(saveResultText(outcome));
    }catch(e){message(e.message);}finally{exporting=false;buttons();}
  };
  audio.ontimeupdate=()=>{if(!renderPlan)return;const i=renderPlan.measures.findIndex(m=>audio.currentTime>=secondsAt(renderPlan,m.start)&&audio.currentTime<secondsAt(renderPlan,m.end));q('[data-position]').textContent=i<0?'':(renderPlan.startMeasure+i)+'마디';};
  noteEditor=mountNoteEditor({host:dialog,context:()=>{const {plan,model}=getInputs(false);return [{id:'single',name:'선택한 보컬',plan,model,displayShift:registerShift(plan,model,q('[data-register]').value)}];},onChange:()=>{invalidate('음표 표현 편집이 변경되었습니다. 다시 생성해 주세요.');buttons();},isLocked:()=>busy||exporting||projectBusy||libraryBusy,onSelection:i=>workspace?.select(i)});
  async function boundedAudio(response){
    const reader=response.body?.getReader();if(!reader)throw Error('WAV 응답 없음');const chunks=[];let n=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>160*1024*1024){await reader.cancel();throw Error('WAV 크기 한도');}chunks.push(value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(n);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.byteLength;}return bytes;
  }
  ensemble=mountEnsemble({
    dialog,
    context:()=>({doc:state.doc,filename:state.filename,models,lanes:[...lane.options].map(o=>({value:o.value,label:o.textContent})),
      range:{defaultBpm:Number(q('[data-bpm]').value),tempoScale:Number(q('[data-tempo-scale]').value),startMeasure:Number(q('[data-from]').value),endMeasure:q('[data-to]').value?Number(q('[data-to]').value):null},
      backing:backing&&q('[data-backing-confirm]').checked?{bytes:backing.bytes,offset:Number(q('[data-backing-offset]').value),vocalGain:Number(q('[data-vocal-gain]').value)/100,gain:Number(q('[data-backing-gain]').value)/100}:null}),
    isLocked:()=>!ensembleLock&&(busy||exporting||projectBusy||libraryBusy),
    lock:active=>{
      ensembleLock=active;busy=active;if(active)review?.stop();review?.sync();workspace?.sync();noteEditor?.sync();
      if(active){audio.pause();lockSnapshot=[...dialog.querySelectorAll(renderFields+', [data-full-range],[data-selected-range],[data-render],[data-project],[data-connect],[data-pair],[data-disconnect],[data-logic],[data-midi],[data-download],[data-save-mode],[data-mix-preview],[data-vocal-preview],[data-token]')].map(el=>[el,el.disabled]);for(const [el] of lockSnapshot)el.disabled=true;}
      else{for(const [el,disabled] of lockSnapshot)el.disabled=disabled;lockSnapshot=[];buttons();}
    },
    render:async row=>{
      const response=await request('/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:row.plan,modelId:row.model.id,style:row.style})});
      if(!response.ok)throw Error('렌더 실패 ('+response.status+').');
      return boundedAudio(response);
    },
    saveFile,getEdited:()=>{const latest=latestResult();return latest&&result?{identity:result.identity,original:result.bytes,bytes:latest.bytes}:null;}
  });
  // Explicit local checkpoint workflow; no silent replacement of the user's score.
  const project=document.createElement('section');project.className='vocal-project-panel';
  project.innerHTML='<h3>Project / 작업 저장</h3><p>악보·가창 설정·캐릭터·음표별 편집을 함께 저장합니다. JSON은 기존 설정 전용입니다. 음원 프로젝트(.jwoo)는 원본·편집 WAV, 이력, 반주와 성부 음원을 포함합니다. 접근 키와 모델 파일은 포함하지 않습니다.</p><label>프로젝트 이름<input data-project-title maxlength="160" placeholder="현재 악보 이름"></label><div class="vocal-actions"><button type="button" data-save-project>설정 JSON 저장</button><button type="button" data-save-session>음원 프로젝트 저장 (.jwoo)</button><button type="button" data-checkpoint>로컬 이력 저장</button></div><label>저장한 프로젝트 파일 열기<input type="file" data-load-project accept=".json,.jwoo,application/json,application/octet-stream"></label><p data-project-status role="status" aria-live="polite"></p><div class="vocal-actions"><button type="button" data-project-restore hidden>확인 후 프로젝트 복원 (현재 악보 교체 가능)</button><button type="button" data-project-cancel hidden>복원 취소</button></div><h4>최근 로컬 저장 지점 (최대 5개)</h4><div data-project-history></div><h4>현재 연결의 단일 보컬 음원 보관함</h4><p>최대 128 MiB · 이전 결과는 현재 악보의 최신 음원으로 취급하지 않습니다. 연결을 다시 설정하면 비워집니다.</p><div data-audio-library></div><button type="button" data-audio-clear>보관함 비우기</button>';
  q('[data-save-settings]').insertAdjacentElement('afterend',project);const pq=s=>project.querySelector(s),pm=s=>pq('[data-project-status]').textContent=s;
  const archiveBox=document.createElement('section');archiveBox.dataset.desktopArchive='';archiveBox.hidden=!isDesktopWorkspace(location.href);project.append(archiveBox);
  let pending=null,history=[],projectTicket=0,projectLock=[];
  function setProjectBusy(active){projectBusy=active;if(active){projectLock=[...dialog.querySelectorAll('button,input,select,textarea')].filter(e=>!project.contains(e)).map(e=>[e,e.disabled]);for(const [e] of projectLock)e.disabled=true;}else{for(const [e,disabled] of projectLock)e.disabled=disabled;projectLock=[];modelSel.disabled=!modelSel.options.length;const m=currentModel();for(const [key,,,,cap] of controls)exp.querySelector('[data-key="'+key+'"]').disabled=!m?.expressions.includes(cap);q('[data-project]').disabled=!m;buttons();}projectPanel.sync();}
  function snapshotSettings(){const {model,style}=getInputs(false);return {lane:JSON.parse(lane.value),verse:q('[data-verse]').value,defaultBpm:Number(q('[data-bpm]').value),tempoScale:Number(q('[data-tempo-scale]').value),startMeasure:Number(q('[data-from]').value),endMeasure:q('[data-to]').value?Number(q('[data-to]').value):null,chordMode:q('[data-chord]').value,missingLyric:q('[data-missing]').value,gender:model.gender,modelId:model.id,register:q('[data-register]').value,preset:q('[data-style]').value,style,backingOffset:Number(q('[data-backing-offset]').value),vocalGain:Number(q('[data-vocal-gain]').value),backingGain:Number(q('[data-backing-gain]').value)};}
  async function snapshot(){
    const doc=state.doc;if(!doc)throw Error('악보를 먼저 여세요.');const filename=(state.filename||'score.musicxml').split(/[\\\\/]/).at(-1).slice(0,180),xml=new XMLSerializer().serializeToString(doc),settings=snapshotSettings(),singleEdits=noteEditor.snapshot(),e=ensemble.snapshot();
    const desktopView=desktopWorkspace?.snapshotView();
    const p={schema:'jwoo-vocal-project-v1',savedAt:new Date().toISOString(),title:pq('[data-project-title]').value.trim()||filename.slice(0,160),score:{filename,xml,sha256:await sha256(xml)},settings,tracks:e.tracks,singleEdits,ensembleEdits:e.edits,workflow:{region:review?.settings()??{from:1,to:1},...(desktopView?{desktopView}: {})}};
    if(doc!==state.doc||xml!==new XMLSerializer().serializeToString(state.doc))throw Error('저장 중 악보 변경');validateProjectForScore(p,doc,models);await encodeProject(p);return p;
  }
  async function refreshHistory(){try{history=await historyList();drawHistory();}catch(e){pm(e.message);}}
  function drawHistory(){
    const box=pq('[data-project-history]');box.replaceChildren();
    for(const entry of history){const row=document.createElement('div');row.className='vocal-library-row';const label=document.createElement('span');label.textContent=entry.title+' · '+new Date(entry.savedAt).toLocaleString();const load=document.createElement('button');load.type='button';load.dataset.historyLoad=entry.id;load.textContent='복원 준비';load.onclick=()=>prepare(entry.text);const del=document.createElement('button');del.type='button';del.textContent='삭제';del.onclick=async()=>{if(busy||exporting||projectBusy||!window.confirm('이 로컬 저장 지점을 삭제할까요?'))return;try{await historyDelete(entry.id);await refreshHistory();}catch(e){pm(e.message);}};row.append(label,load,del);box.append(row);}
    projectPanel?.sync();
  }
  function drawLibrary(){const box=pq('[data-audio-library]');box.replaceChildren();for(const [id,m] of [...audioLibrary].reverse()){if(!singleCache.items.has(id))continue;const row=document.createElement('div');row.className='vocal-library-row';const l=document.createElement('span');l.textContent=m.title+' · '+m.range+'마디 · '+m.model+' · '+new Date(m.savedAt).toLocaleTimeString();const b=document.createElement('button');b.type='button';b.dataset.libraryDownload='1';b.textContent='WAV 저장';b.onclick=()=>{const bytes=singleCache.get(id);if(bytes)void saveSingle('wav','archived-vocal-'+m.savedAt.replace(/[^0-9]/g,''),()=>bytes,()=>singleCache.items.has(id),m.title,pm);};row.append(l,b);box.append(row);}}
  function drawProtectedArchive(){
   if(!isDesktopWorkspace(location.href))return;
   archiveBox.replaceChildren();const h=document.createElement('h4');h.textContent='이전 음원 보호 보관함';archiveBox.append(h);
   const info=document.createElement('p');info.textContent='현재 악보의 최신 음원이 아닙니다. 편집된 이전 음원 최대 2개를 자동 삭제 없이 보관합니다. 로컬 보관함 저장을 실행하면 재시작 후 복원할 수 있습니다. 이력은 보존되지만 현재 프로젝트로 재적용하지 않습니다. 미처리 편집은 최신 WAV로 표시하지 않습니다.';archiveBox.append(info);
   const controls=document.createElement('div');controls.className='vocal-actions';const saveCheckpoint=document.createElement('button'),loadCheckpoint=document.createElement('button'),checkpointInfo=document.createElement('p');saveCheckpoint.type=loadCheckpoint.type='button';saveCheckpoint.dataset.archiveCheckpoint='save';loadCheckpoint.dataset.archiveCheckpoint='load';saveCheckpoint.textContent='로컬 보관함 저장';loadCheckpoint.textContent='저장된 보관함 복원';checkpointInfo.dataset.archiveCheckpointStatus='';checkpointInfo.textContent=archiveCheckpointStatus;controls.append(saveCheckpoint,loadCheckpoint);archiveBox.append(controls,checkpointInfo);
   saveCheckpoint.onclick=async()=>{if(busy||exporting||projectBusy||libraryBusy||!desktopArchive.list().length)return;setProjectBusy(true);try{const old=await readArchiveCheckpoint();if(old&&!window.confirm('기존 로컬 보관함 체크포인트를 새 보관함으로 교체할까요? 기존에 필요한 WAV를 별도로 저장했는지 확인하세요.'))return;const record=await encodeArchiveCheckpoint(desktopArchive.list());await writeArchiveCheckpoint(record,old?.digest??null);const checked=await readArchiveCheckpoint();if(checked?.digest!==record.digest)throw Error('저장 검증 불일치');await decodeArchiveCheckpoint(checked);archiveCheckpointStatus='로컬 보관함 저장 및 해시 검증 완료';}catch(e){archiveCheckpointStatus='로컬 보관함 저장 실패 · '+e.message;}finally{setProjectBusy(false);}};
   loadCheckpoint.onclick=async()=>{if(busy||exporting||projectBusy||libraryBusy)return;if(result||desktopArchive.list().length){archiveCheckpointStatus='현재 음원과 보관함을 보호합니다. 새로 실행한 빈 작업에서 복원하세요.';drawProtectedArchive();return;}setProjectBusy(true);try{const record=await readArchiveCheckpoint();if(!record)throw Error('저장된 보관함이 없습니다.');const rows=await decodeArchiveCheckpoint(record);if(result||desktopArchive.list().length)throw Error('현재 작업이 변경되었습니다. 복원 차단');desktopArchive.restore(rows);archiveCheckpointStatus='로컬 보관함 복원 완료 · 원본·편집 WAV 해시 일치';}catch(e){archiveCheckpointStatus='로컬 보관함 복원 차단 · '+e.message;}finally{setProjectBusy(false);}};
   const entries=desktopArchive.list();saveCheckpoint.disabled=!entries.length;dialog.dataset.protectedAudioCount=String(desktopArchive.size);dialog.dataset.staleAudioCount=String(entries.length);
   for(const entry of entries){const row=document.createElement('div');row.className='vocal-library-row';row.dataset.archiveId=entry.id;const label=document.createElement('span');label.textContent=entry.title+' · '+(entry.edited?'보호된 편집 이력':'이전 원본')+' · '+(entry.latest?'확정 출력 있음':'확정 출력 없음');row.append(label);
    const add=(label,key,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.archiveAction=key;b.onclick=fn;row.append(b);return b;};
    add('원본 WAV 저장','source',()=>void saveSingle('wav','previous-source',()=>entry.source,()=>desktopArchive.get(entry.id)===entry,entry.title,pm));
    if(entry.latest&&entry.latest!==entry.source)add('편집 WAV 저장','edited',()=>void saveSingle('wav','previous-edited',()=>entry.latest,()=>desktopArchive.get(entry.id)===entry,entry.title,pm));
    add('이전 음원 듣기','listen',()=>{analysisPanel?.pauseTiming();analysisPanel?.pauseTuning();audio.pause();dialog.querySelector('[data-ens-audio]')?.pause();review?.stop();if(archivePreviewUrl)URL.revokeObjectURL(archivePreviewUrl);archivePreviewUrl=URL.createObjectURL(new Blob([entry.latest||entry.source],{type:'audio/wav'}));archivePlayer.src=archivePreviewUrl;archivePlayer.hidden=false;void archivePlayer.play().catch(()=>pm('이전 음원을 재생할 수 없습니다.'));});
    add('보호 해제','release',()=>{if(busy||exporting||projectBusy||libraryBusy)return;if(!window.confirm('현재 보관함의 음원과 이력을 해제합니다. 저장된 로컬 체크포인트는 별도로 유지됩니다. 필요한 WAV를 저장하셨습니까?'))return;archivePlayer.pause();archivePlayer.removeAttribute('src');archivePlayer.load();if(archivePreviewUrl)URL.revokeObjectURL(archivePreviewUrl);archivePreviewUrl=null;desktopArchive.release(entry.id);archiveCheckpointStatus='현재 보관함 변경됨 · 저장된 체크포인트는 이전 상태를 유지합니다.';buttons();});archiveBox.append(row);
   }
   archiveBox.append(archivePlayer);
  }
  const archivePlayer=document.createElement('audio');archivePlayer.controls=true;archivePlayer.hidden=true;archivePlayer.dataset.archivePlayer='';
  async function prepare(text,session=null){
    if(busy||exporting||projectBusy||libraryBusy)return;const ticket=++projectTicket;pending=null;setProjectBusy(true);
    try{if(text instanceof Blob){if(text.name?.toLowerCase().endsWith('.jwoo')){session=await unpackSession(text);text=JSON.stringify(session.project);}else{if(text.size>PROJECT_LIMIT)throw Error('프로젝트 8 MiB 한도');text=await text.text();}}const p=await decodeProject(text);const doc=new DOMParser().parseFromString(p.score.xml,'application/xml');if(doc.querySelector('parsererror')||doc.documentElement.localName!=='score-partwise')throw Error('MusicXML 형식 오류');validateProjectForScore(p,doc,models);let verified=null;if(session){const expected=projectAudioInputs(p,doc,models);verified=await validateSessionAudio(session,expected.single,expected.rows,{allowDraftEdits:!!preparedFactory&&nativeDesktop});}if(ticket!==projectTicket)return;pending={p,doc,verified};pm('복원 준비: '+p.title+' · '+p.tracks.length+'개 성부 · 저장된 악보와 설정을 불러오려면 확인하세요.');}catch(e){pm('복원 차단 · '+e.message);}finally{setProjectBusy(false);}
  }
  function applySettings(p){clearAudio();const s=p.settings;refreshLanes();lane.value=JSON.stringify(s.lane);q('[data-verse]').value=s.verse;q('[data-bpm]').value=s.defaultBpm;q('[data-tempo-scale]').value=s.tempoScale;q('[data-from]').value=s.startMeasure;q('[data-to]').value=s.endMeasure??'';q('[data-chord]').value=s.chordMode;q('[data-missing]').value=s.missingLyric;q('[data-gender]').value=s.gender;q('[data-register]').value=s.register??'0';q('[data-style]').value=s.preset;fillModels();modelSel.value=s.modelId;syncStyle();for(const [key] of controls){const el=exp.querySelector('[data-key="'+key+'"]');el.value=s.style[key];el.previousElementSibling.textContent=el.value;}q('[data-backing-offset]').value=s.backingOffset;q('[data-vocal-gain]').value=s.vocalGain;q('[data-backing-gain]').value=s.backingGain;q('[data-backing-confirm]').checked=false;backingLoad++;backing=null;q('[data-backing]').value='';q('[data-backing-info]').textContent='반주 파일은 다시 불러오세요.';noteEditor.restore(p.singleEdits);ensemble.restore({tracks:p.tracks,edits:p.ensembleEdits});pq('[data-project-title]').value=p.title;review?.restore(p.workflow?.region);buttons();}
  pq('[data-project-restore]').onclick=async()=>{
    if(!pending||busy||exporting||projectBusy||libraryBusy)return;if(isDesktopWorkspace(location.href)&&!desktopArchive.canReplace(!!result&&!!analysisPanel?.hasAudioEdits())){pm('보호 음원 보관함을 먼저 저장하고 해제해 주세요.');return;}const {p,doc,verified}=pending;const ticket=++projectTicket;setProjectBusy(true);
    try{validateProjectForScore(p,doc,models);const same=state.doc&&new XMLSerializer().serializeToString(state.doc)===p.score.xml;
      if(!same){if(!await openScore(doc,p.score.filename))throw Error('악보 열기 실패 · 기존 작업 보존');}
      if(ticket!==projectTicket)throw Error('복원 취소');validateProjectForScore(p,state.doc,models);applySettings(p);if(verified){if(verified.backing){backing=verified.backing;q('[data-backing-confirm]').checked=backing.confirmed;q('[data-backing-info]').textContent=backing.name+' · '+backing.seconds.toFixed(3)+'초 · 저장된 반주';ensemble.backingChanged();}if(verified.single){const inputs=getInputs();result={...inputs,bytes:verified.single.bytes,identity:renderIdentity(inputs),doc:state.doc};url=URL.createObjectURL(new Blob([result.bytes],{type:'audio/wav'}));renderPlan=result.plan;audio.src=url;audio.hidden=false;q('[data-download]').hidden=false;q('[data-preview-actions]').hidden=false;analysisPanel.restore(result,verified.single);}ensemble.restoreAudio(verified.tracks);buttons();}desktopWorkspace?.restoreView(p.workflow?.desktopView);pending=null;pm(verified?'음원 프로젝트 복원 완료 · AI 재생성 없음':'프로젝트 복원 완료 · 반주는 다시 불러오고 음원은 생성하거나 보관함에서 확인하세요.');
    }catch(e){pm('복원 실패 · '+e.message);}finally{setProjectBusy(false);}
  };
  pq('[data-project-cancel]').onclick=()=>{pending=null;projectTicket++;pm('복원을 취소했습니다.');projectPanel.sync();};
  pq('[data-load-project]').onchange=async()=>{const f=pq('[data-load-project]').files?.[0];pq('[data-load-project]').value='';if(!f)return;await prepare(f);};
  async function sessionBlob(){
   const p=await snapshot(),assets=Object.create(null),s={single:null,ensemble:[],backing:null};
   if(validResult()){
    const captured=result,x=analysisPanel.snapshot();s.single={plan:captured.plan,identity:captured.identity,source:'single-source',analysis:x?.analysis||null,pitch:null,timing:null};assets['single-source']=captured.bytes;
    if(x){
     if(x.orderedHistory)s.single.orderedHistory=x.orderedHistory;
     s.single.pitch={history:x.pitch.history,output:null};s.single.timing={history:x.timing.history,output:null,loop:x.timing.loop};
     if(x.pitch.output){assets['single-pitch']=x.pitch.output.bytes;s.single.pitch.output={asset:'single-pitch',observed:x.pitch.output.observed};}
     if(x.timing.output){assets['single-timing']=x.timing.output.bytes;s.single.timing.output={asset:'single-timing',observed:x.timing.output.observed,inputSha:await sha256(x.pitch.history.current.length?x.pitch.output.bytes:captured.bytes)};}
    }
   }
   for(const [i,t] of ensemble.audioSnapshot().entries()){const id='track-'+i;assets[id]=t.bytes;if(t.edited)assets[id+'-edited']=t.edited;s.ensemble.push({id:t.id,key:t.key,source:id,edited:t.edited?id+'-edited':null});}
   if(backing){assets.backing=backing.bytes;s.backing={asset:'backing',name:backing.name.slice(0,180),confirmed:q('[data-backing-confirm]').checked};}
   const expected=projectAudioInputs(p,state.doc,models);await validateSessionAudio({project:p,state:s,assets},expected.single,expected.rows,{allowDraftEdits:!!preparedFactory&&nativeDesktop});return packSession(p,s,assets);
  }
  pq('[data-save-session]').onclick=async()=>{if(busy||exporting||projectBusy||libraryBusy)return;setProjectBusy(true);const doc=state.doc,xml=new XMLSerializer().serializeToString(doc);try{const outcome=await saveFile('session','Vocal-Session',sessionBlob,()=>state.doc===doc&&new XMLSerializer().serializeToString(doc)===xml,pq('[data-project-title]').value.trim()||state.filename);pm(saveResultText(outcome));}catch(e){pm('음원 프로젝트 저장 실패 · '+e.message);}finally{setProjectBusy(false);}};
  async function save(kind){if(busy||exporting||projectBusy||libraryBusy)return;setProjectBusy(true);try{if(kind==='file'){const doc=state.doc,xml=new XMLSerializer().serializeToString(doc),title=pq('[data-project-title]').value.trim()||state.filename;const outcome=await saveFile('json','Vocal-Project',async()=>encodeProject(await snapshot()),()=>state.doc===doc&&new XMLSerializer().serializeToString(doc)===xml,title);pm(saveResultText(outcome));}else{const p=await snapshot();await historySave(p);await refreshHistory();pm('로컬 이력 저장 완료');}}catch(e){pm('저장 실패 · '+e.message);}finally{setProjectBusy(false);}}
  pq('[data-save-project]').onclick=()=>save('file');pq('[data-checkpoint]').onclick=()=>save('history');pq('[data-audio-clear]').onclick=()=>{if(busy||exporting||projectBusy)return;singleCache.clear();audioLibrary.clear();review?.clear();review?.sync();drawLibrary();pm('보관함을 비웠습니다. 현재 가창 결과는 유지합니다.');};
  projectPanel={sync:()=>{const locked=busy||exporting||projectBusy||libraryBusy;for(const e of project.querySelectorAll('button,input'))e.disabled=locked;for(const key of ['[data-save-project]','[data-save-session]','[data-checkpoint]'])pq(key).disabled=locked||!state.doc||!currentModel();pq('[data-project-restore]').hidden=!pending;pq('[data-project-cancel]').hidden=!pending;drawLibrary();drawProtectedArchive();for(const e of project.querySelectorAll('[data-audio-library] button,[data-desktop-archive] button'))e.disabled=locked||(e.dataset.archiveCheckpoint==='save'&&!desktopArchive.list().length);}};
  q('.jwoo-vocal-launch').addEventListener('click',()=>{void refreshHistory();projectPanel.sync();});
  const libraryHost=document.createElement('div');q('[data-voice-hint]').before(libraryHost);
  async function refreshInstalled(model,guard=()=>true,select=false){
    const ticket=connectionEpoch,r=await request('/voices');if(!r.ok)throw Error('모델 목록 갱신 실패');
    const data=await r.json();if(ticket!==connectionEpoch||!guard())return;
    const previous=currentModel()?.id;models=data.voices.filter(v=>v&&typeof v.id==='string'&&Array.isArray(v.expressions));fillModels();
    if(previous&&!models.some(v=>v.id===previous)){singleCache.clear();audioLibrary.clear();review?.clear();noteEditor?.clear();invalidate('선택한 보컬이 제거되었습니다. 다른 보컬을 선택하세요.');}
    const match=model?models.find(v=>v.catalogId===model.id&&v.gender===model.gender):null;
    if(model&&!match)throw Error('설치 모델 확인 실패');
    if(match&&(select||!previous)){
      q('[data-gender]').value=match.gender;fillModels();modelSel.value=match.id;
      invalidate('보컬 선택이 변경되었습니다.');syncStyle();
    }
    buttons();
  }
  voiceLibrary=mountVoiceLibrary({host:libraryHost,request,isLocked:()=>busy||exporting||projectBusy,
    onBusy:active=>{libraryBusy=active;buttons();},
    onInstalled:(model,guard)=>refreshInstalled(model,guard),
    onSelect:async model=>{try{await refreshInstalled(model,()=>!busy&&!projectBusy&&!exporting,true);}catch(e){message(e.message);}}
  });
  workspace=mountVocalWorkspace({dialog,libraryHost,project,getPlan:()=>currentModel()?getInputs().plan:getScorePlan(),canEdit:()=>!!currentModel()&&!busy&&!exporting&&!projectBusy&&!libraryBusy,selectNote:i=>noteEditor.selectNote(i),canPitch:()=>currentModel()?.noteEditVersion===1&&currentModel().expressions.includes('pitch'),editContext:()=>[state.doc,scoreSource(),currentModel()?.id,q('[data-register]').value],applyPitch:(i,points)=>noteEditor.pitch('single',i,points),applyGeometry:(indices,delta)=>{const {plan,model}=getInputs(false),shift=registerShift(plan,model,q('[data-register]').value);noteEditor.geometry('single',indices,delta,p=>applyVocalRegister(p,model,String(shift)));},stepHistory:direction=>{const {plan,model}=getInputs(false),shift=registerShift(plan,model,q('[data-register]').value);return noteEditor.history('single',direction,p=>applyVocalRegister(p,model,String(shift)));},onMessage:message,locked:()=>busy||exporting||projectBusy||libraryBusy});
  analysisPanel=mountAudioAnalysis({onRetire:preserveBeforeReset,createPlanNote:n=>{if(result&&analysisPanel?.hasAudioEdits()&&desktopArchive.size>=2)throw Error('보호 음원 보관함을 먼저 저장하고 해제하세요.');const {plan,model}=getInputs(false),shift=registerShift(plan,model,q('[data-register]').value);return noteEditor.create('single',{...n,tone:n.tone-shift},p=>applyVocalRegister(p,model,String(shift)));},canPitchPlan:()=>currentModel()?.noteEditVersion===1&&currentModel().expressions.includes('pitch'),editPlanPitch:(i,pts)=>noteEditor.pitch('single',i,pts),editPlanLyric:(i,v)=>noteEditor.lyric('single',i,v),getPlan:()=>currentModel()?getInputs().plan:getScorePlan(),canEditPlan:()=>!!currentModel()&&!busy&&!exporting&&!projectBusy&&!libraryBusy,planContext:()=>[state.doc,scoreSource(),currentModel()?.id,q('[data-register]').value],editPlan:(indices,delta)=>{const {plan,model}=getInputs(false),shift=registerShift(plan,model,q('[data-register]').value);noteEditor.geometry('single',indices,delta,p=>applyVocalRegister(p,model,String(shift)));},historyPlan:direction=>{const {plan,model}=getInputs(false),shift=registerShift(plan,model,q('[data-register]').value);return noteEditor.history('single',direction,p=>applyVocalRegister(p,model,String(shift)));},onPlanMessage:message,host:dialog.querySelector('[data-workspace-section=editor]'),getResult:()=>validResult()?result:null,request,locked:()=>busy||exporting||projectBusy||libraryBusy,available:()=>analysisSupported&&engineAuthorized,tuningAvailable:()=>tuningSupported&&engineAuthorized,timingAvailable:()=>timingSupported&&engineAuthorized,liveAvailable:()=>nativeDesktop&&(livePitchSupported||!!preparedFactory)&&engineAuthorized,livePreviewFactory:()=>preparedFactory,liveEngineOrigin:host,pauseOther:()=>{archivePlayer.pause();audio.pause();dialog.querySelector('[data-ens-audio]')?.pause();review?.stop();},selectNote:i=>{noteEditor.selectNote(i);workspace?.select(i);},setLock:active=>{exporting=active;if(active){audio.pause();dialog.querySelector('[data-ens-audio]')?.pause();}buttons();},onOutputState:buttons,saveTuned:(bytes,guard,suffix='tuned-vocal')=>saveSingle('wav',suffix,typeof bytes==='function'?bytes:()=>bytes,guard)});
  const exportSection=dialog.querySelector('[data-workspace-section=export]');
  const alignedButton=document.createElement('button');alignedButton.type='button';alignedButton.dataset.alignedWav='1';alignedButton.textContent='Logic용 정렬 WAV만 저장';q('[data-logic]').before(alignedButton);
  alignedButton.onclick=()=>{const ticket=outputTicket();if(!ticket)return;void saveSingle('wav','score-start-aligned',async()=>(await workerJob('aligned',[(await ticket.provide()).bytes,ticket.captured.plan])).wav,ticket.current);};
  review=mountIterationPanel({host:dialog.querySelector('[data-workspace-section=editor]'),cache:singleCache,getInputs,getFull:()=>validResult()?{...result,source:scoreSource()}:null,getDoc:()=>state.doc,getSource:scoreSource,render:async x=>{const r=await request('/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:x.plan,modelId:x.model.id,style:x.style})});if(!r.ok)throw Error('구간 가창 실패 ('+r.status+')');return boundedAudio(r);},locked:()=>busy||exporting||projectBusy||libraryBusy||!engineAuthorized||!currentModel(),setLock:active=>{exporting=active;buttons();},pauseMain:()=>{audio.pause();dialog.querySelector('[data-ens-audio]')?.pause();},onMetrics:()=>{dialog.dataset.planMemoHits=String(planMemo.hits);dialog.dataset.planMemoMisses=String(planMemo.misses);}});
  dialog.querySelector('[data-tuning-audio]')?.addEventListener('play',()=>{analysisPanel?.pauseTiming();audio.pause();dialog.querySelector('[data-ens-audio]')?.pause();review?.stop();});
  audio.addEventListener('play',()=>{archivePlayer.pause();analysisPanel?.pauseTiming();review?.stop();dialog.querySelector('[data-tuning-audio]')?.pause();});dialog.querySelector('[data-ens-audio]')?.addEventListener('play',()=>{archivePlayer.pause();analysisPanel?.pauseTiming();review?.stop();});
  dialog.addEventListener('close',()=>{archivePlayer.pause();analysisPanel?.close();review?.close();workspace?.close();ensemble?.onClose();voiceLibrary?.close();clearInterval(probeTimer);probeTimer=null;});
  if(isDesktopWorkspace(location.href))desktopWorkspace=mountDesktopWorkspace(dialog,analysisPanel);
  syncStyle();buttons();
}
