// Explicit local Desktop candidate surface. Legacy web UI remains unchanged.
// A single active editor surface (score input OR measured audio) shares a fixed
// viewport; settings are a bounded overlay rather than a second long page.
export function isDesktopWorkspace(url){
 const u=new URL(url);
 return u.origin==='http://127.0.0.1:19474'&&u.searchParams.get('studio')==='desktop';
}
export function mountDesktopWorkspace(dialog){
 const q=s=>dialog.querySelector(s),mk=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
 const editor=q('[data-workspace-section=editor]'),side=q('.vw-sidebar'),body=q('.vw-body'),center=q('.vw-center'),analysis=q('[data-analysis-panel]'),roll=q('.vw-roll'),note=q('.vocal-note-editor'),review=q('.vocal-iteration');
 const pitch=q('[data-tuning-panel]'),timing=q('[data-timing-panel]'),inspector=q('.vw-studio-inspector');
 if(!editor||!side||!body||!center||!analysis||!roll||!note||!review||!pitch||!timing||!inspector)throw Error('Desktop workspace missing required components');
 dialog.dataset.desktopStudio='true';
 const bar=mk('div','desktop-editor-bar'),makeButton=(label,action,fn)=>{const b=mk('button','',label);b.type='button';b.dataset.desktopAction=action;b.onclick=fn;return b;};
 const input=makeButton('가창 입력','input',()=>view('input')),actual=makeButton('실제 가창','actual',()=>view('actual')),settings=makeButton('설정 닫기','settings',()=>setPanel(null));
 const information=mk('output','desktop-editor-state','악보 입력');
 bar.append(input,actual,information);editor.prepend(bar);
 const synthesis=mk('div','desktop-synthesis');synthesis.append(roll,note);editor.append(synthesis);
 const head=mk('div','desktop-settings-head');head.append(mk('strong','','설정 및 파일'),settings);side.prepend(head);
 const groups={
  score:[q('[data-workspace-section=score]')],
  library:[q('[data-workspace-section=voice]'),q('[data-workspace-section=engine]'),q('[data-workspace-section=library]')],
  mix:[q('[data-workspace-section=mix]')],export:[q('[data-workspace-section=export]')],
  project:[q('[data-workspace-section=project]')],review:[review]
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
 const detailTabs=mk('div','desktop-inspector-tabs'),pitchTab=makeButton('피치·표현','pitch',()=>detail('pitch')),timingTab=makeButton('시간·분할','timing',()=>detail('timing'));detailTabs.append(pitchTab,timingTab);inspector.prepend(detailTabs);inspector.append(timing);
 const quick=mk('div','desktop-direct-tools');
 for(const selector of ['[data-tuning-action=smart]','[data-tuning-action=center]','[data-tuning-action=pen]','[data-tuning-action=undo]','[data-tuning-action=redo]','[data-timing-action=split]','[data-timing-action=merge]']){const b=q(selector);if(b)quick.append(b);}
 q('.vw-analysis-tools').after(quick);
 function detail(kind){inspector.dataset.desktopDetail=kind;pitchTab.setAttribute('aria-pressed',String(kind==='pitch'));timingTab.setAttribute('aria-pressed',String(kind==='timing'));}
 detail('pitch');
 function view(next){
  mode=next;dialog.dataset.desktopEditor=mode;editor.dataset.audioFocus='false';
  input.setAttribute('aria-pressed',String(mode==='input'));actual.setAttribute('aria-pressed',String(mode==='actual'));
  information.value=mode==='input'?'악보·가사 입력 (변경 시 재합성)':'실제 WAV 직접 편집';
  synthesis.hidden=mode!=='input';analysis.hidden=mode!=='actual';
  if(mode==='actual'&&analysis.dataset.analysisState==='ready')q('[data-tuning-action=smart]')?.click();
 }
 let last=analysis.dataset.analysisState;
 const observer=new MutationObserver(()=>{
  const state=analysis.dataset.analysisState;if(state===last)return;last=state;
  if(state==='pending'||state==='ready'||state==='error'){view('actual');setPanel(null);}
  else if(state==='empty'&&mode==='actual')view('input');
 });
 observer.observe(analysis,{attributes:true,attributeFilter:['data-analysis-state']});
 dialog.addEventListener('close',()=>setPanel(null));
 view('input');setPanel('library');
 return {analyzeNew(){const run=q('[data-analysis-run]');if(!run||run.disabled||analysis.dataset.analysisState!=='empty')return false;view('actual');setPanel(null);run.click();return true;}};
}
