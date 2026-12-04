// Voice Library: authenticated local engine only; no model download in browser.
const activeStates=new Set(['queued','downloading','installing','probing','committing','cancelling','removing']);
const labels={queued:'설치 준비',downloading:'다운로드 중',installing:'모델 설치 중',probing:'한국어 가창 검증 중',committing:'설치 정보 저장 중',cancelling:'취소 처리 중',installed:'설치 완료',failed:'설치 실패',cancelled:'설치 취소됨',removing:'모델 제거 중',removed:'모델 등록 제거 완료'};
const errors={DISK_FULL:'설치 대상 볼륨의 가용 공간이 부족합니다.',STORAGE_CHECK_FAILED:'설치 대상 볼륨의 가용 공간을 확인하지 못했습니다. 저장 공간 부족으로 판정하지 않았습니다.',DIGEST_MISMATCH:'파일 무결성 검증에 실패했습니다.',SIZE_MISMATCH:'다운로드 파일 크기가 다릅니다.',NETWORK_ERROR:'네트워크 연결을 확인해 주세요.',DOWNLOAD_FAILED:'다운로드에 실패했습니다. 다시 시도해 주세요.',SOURCE_UNAVAILABLE:'공식 다운로드 서버에 연결할 수 없습니다.',SOURCE_NOT_AUTHORIZED:'공식 공급 경로가 준비되지 않았습니다.',TERMS_REQUIRED:'현재 이용약관에 동의해 주세요.',NATIVE_INSTALL_OR_PROBE_FAILED:'설치 또는 한국어 가창 검증에 실패했습니다.',EXISTING_DATA_CONFLICT:'기존 모델 파일과 충돌합니다. 기존 파일은 보존됩니다.',INSTALL_BUSY:'다른 모델을 설치하고 있습니다.',RENDER_BUSY:'가창 작업을 마친 후 설치해 주세요.',CANCELLED:'설치가 취소되었습니다.',REGISTERED_BANK_MISSING:'등록된 모델 파일을 찾을 수 없습니다.',REGISTRY_CHANGED:'다른 작업에서 모델 정보가 변경되었습니다.',NOT_CANCELLABLE:'현재 단계는 취소할 수 없습니다.',UNKNOWN_JOB:'이전 설치 작업을 찾을 수 없습니다. 새로고침해 주세요.',INSTALL_FAILED:'설치에 실패했습니다.'};
const describe=code=>errors[code]||'로컬 엔진 연결 또는 설치 상태를 확인해 주세요.';
const mb=n=>(n/1000000).toFixed(1)+' MB';
const gib=n=>(n/1024**3).toFixed(2)+' GiB';
const byteCount=n=>Number.isSafeInteger(n)&&n>=0;
function validStorage(s){return s&&['sufficient','insufficient','unknown'].includes(s.state)&&byteCount(s.archiveBytes)&&byteCount(s.reserveBytes)&&byteCount(s.requiredBytes)&&s.requiredBytes===s.archiveBytes+s.reserveBytes&&(s.state==='unknown'?s.availableBytes===null&&s.shortfallBytes===null:byteCount(s.availableBytes)&&byteCount(s.shortfallBytes)&&s.shortfallBytes===Math.max(0,s.requiredBytes-s.availableBytes)&&s.state===(s.shortfallBytes?'insufficient':'sufficient'));}
function storageText(s){
 if(!validStorage(s))return '설치 공간 정보 미확인 · 설치 시작 시 다시 검사합니다.';
 const base='설치 대상 볼륨 · 필요 '+gib(s.requiredBytes)+' (다운로드 '+gib(s.archiveBytes)+' + 임시 작업 여유 '+gib(s.reserveBytes)+')';
 return base+(s.state==='unknown'?' · 가용 공간 확인 불가':' · 검사 당시 가용 '+gib(s.availableBytes)+(s.shortfallBytes?' · 부족 '+gib(s.shortfallBytes):' · 공간 충족'));
}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function validModel(m){return m&&typeof m.id==='string'&&m.id.length<=120&&/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(m.id)&&typeof m.label==='string'&&typeof m.credit==='string'&&['여성','남성','기타'].includes(m.gender)&&typeof m.termsRevision==='string'&&typeof m.termsUrl==='string'&&/^https:\/\/[^ ]+$/.test(m.termsUrl)&&Number.isSafeInteger(m.bytes)&&m.bytes>=0&&typeof m.installed==='boolean'&&['available','awaiting-source-authorization'].includes(m.availability);}
function validJob(j){return j===null||j&&typeof j.jobId==='string'&&typeof j.modelId==='string'&&Object.hasOwn(labels,j.state)&&Number.isSafeInteger(j.received)&&Number.isSafeInteger(j.total)&&j.received>=0&&j.total>=0&&j.received<=j.total;}
export function mountVoiceLibrary({host,request,isLocked,onBusy,onInstalled,onSelect}){
 const root=el('section','vocal-voice-library');root.setAttribute('aria-label','Voice Library');
 root.innerHTML='<div class="voice-library-heading"><div><span class="voice-library-kicker">J-WOO / VOICES</span><h3>Voice Library</h3></div><button type="button" data-library-refresh>새로고침</button></div><p data-library-status role="status" aria-live="polite">로컬 엔진을 연결하면 보컬을 설치할 수 있습니다.</p><div class="voice-library-filters" role="group" aria-label="보컬 성별 필터"><button type="button" data-library-filter="all" aria-pressed="true">전체</button><button type="button" data-library-filter="여성" aria-pressed="false">여성</button><button type="button" data-library-filter="남성" aria-pressed="false">남성</button></div><div data-library-cards></div><div data-library-job hidden><div class="voice-library-job-line"><strong data-library-job-name></strong><span data-library-job-state role="status" aria-live="polite"></span></div><progress data-library-progress max="100" value="0" aria-label="다운로드 진행률"></progress><p data-library-bytes></p><p data-library-error role="status"></p><div class="voice-library-job-actions"><button type="button" data-library-cancel hidden>설치 취소</button><button type="button" data-library-retry hidden>다시 시도</button></div></div>';
 host.append(root);
 const q=s=>root.querySelector(s),cards=q('[data-library-cards]'),status=q('[data-library-status]'),jobPanel=q('[data-library-job]');
 let models=[],job=null,enabled=false,connected=false,visible=false,epoch=0,timer=null,pending=false,uncertain=false,checking=false,filter='all',consent=null,lastCompleted=null,lastBusy=false;
 const busy=()=>pending||uncertain||checking||!!job&&activeStates.has(job.state);
 function sync(){
  const b=busy();if(b!==lastBusy){lastBusy=b;onBusy(b);}
  const locked=isLocked();
  q('[data-library-refresh]').disabled=!enabled||!connected||pending||checking||locked;
  for(const b of root.querySelectorAll('[data-library-install],[data-library-remove],[data-library-update]'))b.disabled=locked||busy()||!enabled||!connected;
  for(const b of root.querySelectorAll('[data-library-use]'))b.disabled=locked||busy()||!connected;
  q('[data-library-cancel]').disabled=pending||checking||uncertain||locked||!connected||!job||!['queued','downloading','installing','probing'].includes(job.state);
  q('[data-library-retry]').disabled=pending||checking||uncertain||locked||!connected||!job||job.operation==='remove'||!['failed','cancelled'].includes(job.state);
  if(consent){const box=q('[data-library-consent]');if(box)box.disabled=locked||busy()||!connected;const confirm=q('[data-library-confirm]');if(confirm)confirm.disabled=!box?.checked||locked||busy()||!connected;}
 }
 function drawCards(){
  cards.replaceChildren();consent=null;
  for(const m of models.filter(m=>filter==='all'||m.gender===filter)){
   const card=el('article','voice-library-card');card.dataset.voiceId=m.id;
   const info=el('div','voice-library-info'),gender=el('span','voice-library-gender',m.gender),title=el('h4','',m.label),meta=el('p','',m.credit+(m.version?' · '+m.version:'')+(m.bytes?' · '+mb(m.bytes):'')),tag=el('span','voice-library-tag',m.installed?'설치됨':m.availability==='available'?'설치 가능':'준비 중');
   tag.dataset.state=m.installed?'installed':m.availability;info.append(gender,title,meta,tag);if(m.usageScope==='private-noncommercial')info.append(el('p','voice-library-unavailable','개인·비상업적 사용 전용 · 상업적 작업 및 모델 재배포 금지'));if(!m.installed&&m.availability==='available')info.append(el('p','voice-library-storage',storageText(m.storage)));card.append(info);
   const a=el('a','voice-library-terms','이용약관 ↗');a.href=m.termsUrl;a.target='_blank';a.rel='noopener noreferrer';card.append(a);
   if(m.installed){const use=el('button','','사용');use.type='button';use.dataset.libraryUse=m.id;use.onclick=()=>{if(!busy()&&!isLocked())void onSelect(m);};card.append(use);
    if(m.removable===true){const remove=el('button','voice-library-secondary','제거');remove.type='button';remove.dataset.libraryRemove=m.id;remove.onclick=()=>{if(busy()||isLocked()||!connected)return;if(!window.confirm(m.label+' 등록과 검증된 모델 파일을 제거할까요? 공유 의존성과 변경된 파일은 보존합니다.'))return;void action('/install/remove',{modelId:m.id,confirmed:true});};card.append(remove);}
    const next=models.find(v=>v.id===m.updateId&&v.availability==='available'&&!v.installed);if(next){const update=el('button','voice-library-secondary','새 버전 설치');update.type='button';update.dataset.libraryUpdate=next.id;update.onclick=()=>{if(busy()||isLocked()||!connected)return;openConsent(next,card);};card.append(update);}
   }
   else if(m.availability==='available'){
    const install=el('button','','설치');install.type='button';install.dataset.libraryInstall=m.id;install.onclick=()=>{if(busy()||isLocked()||!connected)return;openConsent(m,card);};card.append(install);
   }else{card.append(el('p','voice-library-unavailable','공식 자동 공급 경로 준비 중 · 아직 설치할 수 없습니다.'));}
   cards.append(card);
  }
  if(models.length&&!cards.children.length)cards.append(el('p','','해당 성별의 보컬이 없습니다.'));
  sync();
 }
 function openConsent(m,card){
  q('[data-library-consent-panel]')?.remove();consent=m.id;
  const panel=el('div','voice-library-consent');panel.dataset.libraryConsentPanel='';
  const label=el('label','vocal-check'),check=el('input');check.type='checkbox';check.dataset.libraryConsent='';label.append(check,document.createTextNode(m.usageScope==='private-noncommercial'?'라이선스·캐릭터 조건·크레딧을 확인했으며 비상업적 개인 용도로만 사용합니다.':'공식 이용약관과 크레딧 표기 조건을 확인했으며, 사용할 목적에 동의합니다.'));
  const confirm=el('button','','동의하고 설치');confirm.type='button';confirm.dataset.libraryConfirm='';confirm.disabled=true;
  const dismiss=el('button','voice-library-secondary','취소');dismiss.type='button';dismiss.onclick=()=>{panel.remove();consent=null;};
  check.onchange=sync;confirm.onclick=()=>{if(!check.checked||busy()||isLocked()||!connected)return;panel.remove();consent=null;void action('/install',{modelId:m.id,termsRevision:m.termsRevision,accepted:true});};
  if(m.usageScope==='private-noncommercial'){panel.append(el('p','voice-library-unavailable','비상업적 개인 작업만 허용됩니다. 상업적 사용은 별도 라이선스가 필요하며 모델 재배포·파생 모델 생성은 금지됩니다.'));if(typeof m.characterTermsUrl==='string'&&/^https:\/\/github\.com\/spicytigermeat\/tiger_diffsinger\//.test(m.characterTermsUrl)){const a=el('a','voice-library-terms','캐릭터 이용조건 ↗');a.href=m.characterTermsUrl;a.target='_blank';a.rel='noopener noreferrer';panel.append(a);}}
  panel.append(el('p','',m.label+' · '+mb(m.bytes)+' · 로컬 저장'),el('p','voice-library-storage',storageText(m.storage)),label,confirm,dismiss);card.append(panel);check.focus();sync();
 }
 async function json(route,body){
  const response=await request(route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  let payload;try{payload=await response.json();}catch{throw Error('INVALID_RESPONSE');}
  if(!response.ok){const e=Error(describe(payload?.error));e.http=response.status;throw e;}return payload;
 }
 function clearTimer(){if(timer!==null){clearTimeout(timer);timer=null;}}
 function schedule(){clearTimer();if(visible&&enabled&&connected&&!pending&&(uncertain||job&&activeStates.has(job.state)))timer=setTimeout(()=>void poll(),1000);}
 function drawJob(){
  jobPanel.hidden=!job;if(!job){sync();return;}
  q('[data-library-job-name]').textContent=models.find(m=>m.id===job.modelId)?.label||job.modelId;
  q('[data-library-job-state]').textContent=labels[job.state];
  const p=q('[data-library-progress]');if(job.state==='downloading'||job.state==='installed'||job.state==='failed'||job.state==='cancelled')p.value=job.total?Math.floor(100*job.received/job.total):0;else p.removeAttribute('value');
  q('[data-library-bytes]').textContent=mb(job.received)+' / '+mb(job.total)+(job.attempt>1?' · 재시도 '+job.attempt+'회차':'');
  q('[data-library-error]').textContent=job.state==='failed'?describe(job.error)+(['DISK_FULL','STORAGE_CHECK_FAILED'].includes(job.error)?' '+storageText(job.storage)+' · Finder의 전체 여유 공간과 다를 수 있습니다. 공간 확보 후 다시 시도하세요.':''):'';
  q('[data-library-cancel]').hidden=!activeStates.has(job.state)||['committing','cancelling','removing'].includes(job.state);
  q('[data-library-retry]').hidden=job.operation==='remove'||!['failed','cancelled'].includes(job.state);
  if(job.state==='removed'){q('[data-library-error]').textContent=job.cleanup==='BANK_REMOVED'?'검증된 모델 파일 제거 완료 · 공유 의존성 유지':job.cleanup==='BANK_ALREADY_ABSENT'?'모델 등록 제거 · 파일은 이미 없음':'모델 등록 제거 · 검증되지 않은 파일 또는 정리 상태를 보존했습니다.';}
  sync();
 }
 async function applyJob(next,ticket){
  if(ticket!==epoch)return;if(!validJob(next))throw Error('INVALID_RESPONSE');
  job=next;uncertain=false;drawJob();
  if(['installed','removed'].includes(job?.state)&&lastCompleted!==job.jobId){
   const completeId=job.jobId,modelId=job.modelId;checking=true;sync();
   try{const a=await json('/catalog');if(ticket!==epoch)return;setModels(a.models);
    // Refresh from actual authenticated /voices; never enable an invented voice.
    await onInstalled(job.state==='removed'?null:models.find(m=>m.id===modelId),()=>ticket===epoch);
    if(ticket!==epoch)return;lastCompleted=completeId;status.textContent=job.state==='removed'?'모델 제거 · 가창 목록을 갱신했습니다.':'설치 완료 · 가창 모델 목록을 갱신했습니다.';
   }catch(e){if(ticket===epoch){uncertain=true;status.textContent='설치 정보 갱신 실패 · 새로고침 또는 재연결해 주세요.';}}
   finally{if(ticket===epoch){checking=false;sync();}}
  }
 }
 function setModels(list){if(!Array.isArray(list)||list.length>100||list.some(m=>!validModel(m))||new Set(list.map(m=>m.id)).size!==list.length)throw Error('INVALID_CATALOG');models=list;drawCards();}
 async function poll(){const ticket=epoch;if(!visible||!enabled||!connected||pending||checking)return;try{const a=await json('/install/status');if(ticket!==epoch)return;await applyJob(a.job,ticket);if(ticket===epoch&&!uncertain&&!['installed','removed'].includes(job?.state))status.textContent='보컬 모델을 선택하고 설치할 수 있습니다.';}catch{if(ticket===epoch){uncertain=true;status.textContent='설치 상태 확인 불가 · 연결을 다시 확인 중입니다.';sync();}}finally{if(ticket===epoch)schedule();}}
 async function refresh(){
  if(!enabled||!connected||pending||checking)return;clearTimer();const ticket=++epoch;checking=true;sync();status.textContent='보컬 목록 확인 중…';
  try{const a=await json('/catalog');if(ticket!==epoch)return;setModels(a.models);const b=await json('/install/status');if(ticket!==epoch)return;checking=false;status.textContent='보컬 모델을 선택하고 설치할 수 있습니다.';await applyJob(b.job,ticket);}
  catch{if(ticket===epoch){uncertain=true;status.textContent='Voice Library에 연결하지 못했습니다. 새로고침 또는 재연결해 주세요.';}}
  finally{if(ticket===epoch){checking=false;sync();schedule();}}
 }
 async function action(route,payload){
  if(pending||checking||isLocked()||!connected)return;clearTimer();const ticket=++epoch;pending=true;sync();
  try{const a=await json(route,payload);if(ticket!==epoch)return;pending=false;await applyJob(a.job,ticket);}
  catch(e){if(ticket===epoch){status.textContent=e.http?e.message:'요청 결과 확인 중 · 중복 설치를 방지하기 위해 상태를 다시 확인합니다.';uncertain=!e.http;}}
  finally{if(ticket===epoch){pending=false;sync();if(uncertain)void poll();else schedule();}}
 }
 q('[data-library-refresh]').onclick=()=>void refresh();
 q('[data-library-cancel]').onclick=()=>{if(job&&!q('[data-library-cancel]').disabled)void action('/install/cancel',{jobId:job.jobId});};
 q('[data-library-retry]').onclick=()=>{if(job&&!q('[data-library-retry]').disabled)void action('/install/retry',{jobId:job.jobId});};
 for(const b of root.querySelectorAll('[data-library-filter]'))b.onclick=()=>{filter=b.dataset.libraryFilter;for(const e of root.querySelectorAll('[data-library-filter]'))e.setAttribute('aria-pressed',String(e===b));drawCards();};
 function connect(supported,authorized){
  ++epoch;clearTimer();enabled=!!supported;connected=!!authorized;pending=false;checking=false;uncertain=false;job=null;models=[];lastCompleted=null;drawCards();drawJob();
  root.hidden=!enabled;status.textContent=connected?'보컬 목록 확인 중…':'이 컴퓨터에서 연결을 승인해 주세요.';if(enabled&&connected&&visible)void refresh();
 }
 function open(){visible=true;if(enabled&&connected)void refresh();}
 // Closing does not cancel a local installation; resume from engine state on reopen.
 function close(){visible=false;clearTimer();}
 root.hidden=true;return {connect,open,close,sync,busy};
}
