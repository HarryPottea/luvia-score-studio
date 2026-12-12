// Explicit local Desktop candidate surface. Legacy web UI remains unchanged.
// A single active editor surface (score input OR measured audio) shares a fixed
// viewport; settings are a bounded overlay rather than a second long page.
export function isDesktopWorkspace(url){
 const u=new URL(url);
 return u.origin==='http://127.0.0.1:19474'&&u.searchParams.get('studio')==='desktop';
}
export function mountDesktopWorkspace(dialog,analysisController){
 const q=s=>dialog.querySelector(s),mk=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
 const editor=q('[data-workspace-section=editor]'),side=q('.vw-sidebar'),body=q('.vw-body'),center=q('.vw-center'),analysis=q('[data-analysis-panel]'),roll=q('.vw-roll'),note=q('.vocal-note-editor'),review=q('.vocal-iteration');
 const pitch=q('[data-tuning-panel]'),timing=q('[data-timing-panel]'),inspector=q('.vw-studio-inspector');
 if(!editor||!side||!body||!center||!analysis||!roll||!note||!review||!pitch||!timing||!inspector)throw Error('Desktop workspace missing required components');
 dialog.dataset.desktopStudio='true';
 dialog.dataset.desktopPresentation='logic-ivory';
 // Move the existing controller nodes, not cloned buttons: their pointer,
 // keyboard, playback and validation handlers remain the single authority.
 const layout=q('.vw-studio-layout'),overview=q('[data-desktop-overview]'),transport=q('.vw-studio-transport'),tools=q('.vw-analysis-tools');
 if(layout&&inspector.parentNode===layout) layout.append(inspector);
 if(overview&&transport&&tools){
  const track=mk('div','desktop-track-overview');
  track.setAttribute('role','group');track.setAttribute('aria-label','전체 보컬 트랙');track.append(mk('span','desktop-track-name','Vocal 01'),overview);
  transport.before(track);
 }
 const bar=mk('div','desktop-editor-bar');bar.setAttribute('role','group');bar.setAttribute('aria-label','가창 작업 모드 및 패널');
 const makeButton=(label,action,fn)=>{const b=mk('button','',label);b.type='button';b.dataset.desktopAction=action;b.onclick=fn;return b;};
 const input=makeButton('가창 입력','input',()=>view('input')),actual=makeButton('실제 가창','actual',()=>view('actual')),settings=makeButton('설정 닫기','settings',()=>setPanel(null));
 const information=mk('output','desktop-editor-state','악보 입력');information.setAttribute('aria-live','polite');
 bar.append(input,actual,information);editor.prepend(bar);
 const synthesis=mk('div','desktop-synthesis');synthesis.append(roll);side.append(synthesis);inspector.append(note);
 const head=mk('div','desktop-settings-head');head.append(mk('strong','','설정 및 파일'),settings);side.prepend(head);
 const groups={
  score:[q('[data-workspace-section=score]')],
  library:[q('[data-workspace-section=voice]'),q('[data-workspace-section=engine]'),q('[data-workspace-section=library]')],
  mix:[q('[data-workspace-section=mix]')],export:[q('[data-workspace-section=export]')],
  project:[q('[data-workspace-section=project]')],review:[review],advancedInput:[synthesis]
 };
 for(const node of [...groups.mix,review])side.append(node);
 const panels=[...new Set(Object.values(groups).flat())];
 let current='library',mode='input';
 function setPanel(key){
  current=key;side.hidden=!key;
  for(const p of panels)p.hidden=!groups[key]?.includes(p);
  dialog.dataset.desktopSettings=key||'closed';
  for(const b of dialog.querySelectorAll('[data-workspace-nav],[data-desktop-action=review]'))b.setAttribute('aria-pressed',String(b.dataset.workspaceNav===key||b.dataset.desktopAction===key));
  if(key)side.scrollTop=0;
 }
 for(const b of dialog.querySelectorAll('[data-workspace-nav]')){
  b.onclick=()=>{if(b.dataset.workspaceNav==='editor'){setPanel(null);return;}const key=b.dataset.workspaceNav;setPanel(current===key?null:key);};
 }
 const reviewButton=makeButton('구간 비교','review',()=>setPanel(current==='review'?null:'review'));q('.vw-nav').append(reviewButton);
 // Preserve full synthesis inspector and precise time controls, without two stacked editors.
 const detailTabs=mk('div','desktop-inspector-tabs'),pitchTab=makeButton('피치·표현','pitch',()=>detail('pitch')),timingTab=makeButton('시간·분할','timing',()=>detail('timing'));detailTabs.append(pitchTab,timingTab);bar.append(detailTabs);inspector.append(timing);const detailToggle=makeButton('세부 설정','details',()=>setDetails(inspector.hidden));
 detailToggle.addEventListener('keydown',e=>{if(e.code!=='Space')return;e.preventDefault();e.stopPropagation();if(!e.repeat)detailToggle.click();});
 bar.append(detailToggle);const advanced=makeButton('입력 고급 도구','advanced-input',()=>setPanel(current==='advancedInput'?null:'advancedInput'));bar.append(advanced);
 const quick=mk('div','desktop-direct-tools');quick.setAttribute('role','group');quick.setAttribute('aria-label','가창 직접 편집 도구');
 for(const selector of ['[data-tuning-action=smart]','[data-tuning-action=center]','[data-tuning-action=drift]','[data-tuning-action=modulation]','[data-tuning-action=pen]','[data-tuning-action=undo]','[data-tuning-action=redo]','[data-timing-action=split]','[data-timing-action=merge]']){const b=q(selector);if(b)quick.append(b);}
 q('.vw-analysis-tools').after(quick);
 function setDetails(open){inspector.hidden=!open;dialog.dataset.desktopDetails=open?'open':'closed';detailToggle.setAttribute('aria-expanded',String(open));}function detail(kind,open=true){inspector.dataset.desktopDetail=kind;if(open)setDetails(true);pitchTab.setAttribute('aria-pressed',String(kind==='pitch'));timingTab.setAttribute('aria-pressed',String(kind==='timing'));}
 detail('pitch',false);setDetails(false);
 function view(next){
  mode=analysisController.setTarget(next);dialog.dataset.desktopEditor=mode;editor.dataset.audioFocus='false';
  input.setAttribute('aria-pressed',String(mode==='input'));actual.setAttribute('aria-pressed',String(mode==='actual'));
  information.value=mode==='input'?'악보·가사 입력 (변경 시 재합성)':'실제 WAV 직접 편집';
  analysis.hidden=false;inspector.dataset.desktopTarget=mode;note.hidden=mode!=='input';pitchTab.hidden=timingTab.hidden=mode!=='actual';actual.disabled=analysis.dataset.analysisState!=='ready';
  if(mode==='actual'&&analysis.dataset.analysisState==='ready')q('[data-tuning-action=smart]')?.click();
 }
 let last=analysis.dataset.analysisState;
 const observer=new MutationObserver(()=>{
  const state=analysis.dataset.analysisState;if(state===last)return;last=state;
  if(state==='ready'){view('actual');setPanel(null);setDetails(dialog.clientWidth>=780);}
  else if(state==='pending'||state==='error'||state==='empty'){view('input');if(state==='pending')setPanel(null);}
 });
 observer.observe(analysis,{attributes:true,attributeFilter:['data-analysis-state']});
 dialog.addEventListener('close',()=>setPanel(null));
 view('input');setPanel('library');
 return {snapshotView(){const v=analysisController.snapshotView();return v?{...v,details:!inspector.hidden,detail:inspector.dataset.desktopDetail||'pitch'}:null;},restoreView(v){const target=v?.target==='actual'&&analysis.dataset.analysisState==='ready'?'actual':'input';const wanted=v?{...v,target}:null;queueMicrotask(()=>{view(target);analysisController.restoreView(wanted);detail(v?.detail||'pitch',false);setDetails(!!v?.details);});},analyzeNew(){const run=q('[data-analysis-run]');if(!run||run.disabled||analysis.dataset.analysisState!=='empty')return false;setPanel(null);run.click();return true;}};
}
