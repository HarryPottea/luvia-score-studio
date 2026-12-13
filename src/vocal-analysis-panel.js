import {createOrderedHistory} from './vocal-ordered-history.js';
import {noteEnvelope} from './vocal-editor-envelope.js';
import {drawPitchStroke,pitchPoint} from './vocal-pitch-roll.js';
import {validateAnalysis,mapAnalysisToScore,midiFromHz,scoreTimeMap} from './vocal-analysis.js';
import {sha256} from './vocal-project.js';
import {mountTuningControls} from './vocal-tuning-panel.js';
import {mountTimingPanel} from './vocal-timing-panel.js';
import {gestureKind,visibleTime,sourceToDestination,desktopPitchWindow,desktopDragThreshold,fitNoteWindow,minimumEditorTimeSpan,minimumEditorPitchSpan,marqueeIndices,editorTransform,editorClientPoint,editorDestinationTimeline,forEachVoicedRun,voicedNoteSpans,mapEditorRegions} from './vocal-studio-view.js';
import {noteAuditionWindow,studioNoteHit,studioPlaybackWindow} from './vocal-desktop-transport.js';
const make=(tag,text)=>{const x=document.createElement(tag);if(text)x.textContent=text;return x;};
const noteName=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((m%12)+12)%12]+(Math.floor(m/12)-1);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function mountAudioAnalysis({host,getResult,request,locked,available,selectNote,tuningAvailable=()=>false,timingAvailable=()=>false,liveAvailable=()=>false,livePreviewFactory=()=>null,liveEngineOrigin=null,setLock=()=>{},saveTuned=()=>{},onOutputState=()=>{},pauseOther=()=>{},getPlan=()=>null,canEditPlan=()=>false,editPlan=()=>{},historyPlan=()=>false,onPlanMessage=()=>{},planContext=()=>[],canPitchPlan=()=>false,editPlanPitch=()=>{},editPlanLyric=()=>{},createPlanNote=()=>{},onRetire=()=>{}}){
 const box=make('section');box.className='vw-analysis';box.dataset.analysisPanel='';
 const head=make('div');head.className='vw-analysis-head';
 const title=make('h3','VOCAL STUDIO / 실제 가창 편집'),run=make('button','음원 분석');run.type='button';run.dataset.analysisRun='';
 head.append(title,run);
 const status=make('p','보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.');status.dataset.analysisStatus='';status.setAttribute('role','status');
 const tools=make('div');tools.className='vw-analysis-tools';tools.hidden=true;
 const zoom=make('select');zoom.setAttribute('aria-label','실제 음원 보기 범위');for(const [v,t] of [[0,'전체 음원'],[10,'10초'],[4,'4초'],[1,'1초']])zoom.add(new Option(t,String(v)));
 const pan=make('input');pan.type='range';pan.min='0';pan.step='.01';pan.value='0';pan.setAttribute('aria-label','실제 음원 보기 시작 시간');
 const note=make('select');note.dataset.analysisNote='';note.setAttribute('aria-label','분석 음표 선택');
 tools.append(zoom,pan,note);
 // Desktop only: the same analysis canvas is navigated continuously; legacy presets stay available.
 const navigation=make('div');navigation.className='vw-desktop-navigation';
 const axis=(label,id,max)=>{const l=make('label',label+' '),r=make('input');r.type='range';r.min='0';r.max=String(max);r.step='.01';r.value='0';r.dataset.desktopZoom=id;r.setAttribute('aria-label',label+' 확대');l.append(r);navigation.append(l);return r;};
 const zx=axis('시간축','time',1),zy=axis('음정축','pitch',1);
 const fit=make('button','전체 맞춤');fit.type='button';fit.dataset.desktopViewFit='';navigation.append(fit);
 const fitSelection=make('button','선택 맞춤');fitSelection.type='button';fitSelection.dataset.desktopFitSelection='';navigation.append(fitSelection);
 const overview=make('canvas');overview.dataset.desktopOverview='';overview.tabIndex=0;overview.setAttribute('aria-label','전체 곡 탐색 · 드래그 또는 방향키로 이동');navigation.append(overview);
 const selectionCount=make('output');selectionCount.dataset.desktopSelectionCount='';navigation.append(selectionCount);
 const waveToggle=make('button','파형 접기');waveToggle.type='button';waveToggle.dataset.desktopWaveform='';waveToggle.setAttribute('aria-pressed','false');navigation.append(waveToggle);
 tools.append(navigation);
 const planTools=make('div');planTools.className='vw-plan-tools';
 const planModeButton=(name,mode)=>{const b=make('button',name);b.type='button';b.dataset.planTool=mode;b.onclick=()=>{if(planGesture)return;planMode=mode;refreshPlan();paint();};planTools.append(b);return b;};
 const planSmart=planModeButton('음표','smart'),planCreate=planModeButton('＋ 음표 생성','create'),planPen=planModeButton('피치 펜','pen');
 const planUndo=make('button','실행 취소'),planRedo=make('button','다시 실행');for(const [b,dir] of [[planUndo,'undo'],[planRedo,'redo']]){b.type='button';b.dataset.planHistory=dir;b.onclick=()=>{if(planEditable()){try{historyPlan(dir);refreshPlan();paint();}catch(e){onPlanMessage(e.message);}}};planTools.append(b);}
 const lyricForm=make('form');lyricForm.className='vw-plan-lyric';lyricForm.hidden=true;const lyricField=make('input');lyricField.maxLength=80;lyricField.setAttribute('aria-label','선택 음표 가창 가사');lyricField.dataset.planLyric='';const lyricApply=make('button','적용');lyricApply.type='submit';const lyricCancel=make('button','취소');lyricCancel.type='button';lyricCancel.onclick=()=>{lyricEdit=null;lyricForm.hidden=true;};lyricForm.append(lyricField,lyricApply,lyricCancel);planTools.append(lyricForm);tools.append(planTools);
 lyricForm.onsubmit=e=>{e.preventDefault();const edit=lyricEdit;if(!edit||!planEditable()||edit.key!==planKey||!samePlanContext(edit.context))return;try{editPlanLyric(edit.index,lyricField.value.trim());lyricEdit=null;lyricForm.hidden=true;refreshPlan();paint();}catch(err){onPlanMessage(err.message);}};
 const canvas=make('canvas');canvas.dataset.analysisCanvas='';canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','악보 기준 음표, 관측 피치 곡선 및 실제 WAV 파형');canvas.hidden=true;
 const detail=make('p');detail.dataset.analysisDetail='';detail.className='vw-analysis-detail';
 const legend=make('p','녹색 = 원본 F0 · 갈색 = 튜닝 목표 · 파란색 = 실제 튜닝 출력 F0 · 점선 = 악보 범위 · 파형: 녹색 원본 / 파란색 최종 출력. 목표 피치는 원본 편집 좌표 기준이며 최종 피치는 출력 시간 기준. 무성음은 피치 곡선을 연결하지 않습니다. 음표 경계는 악보 구간 안의 유성음 관측값이며 정확한 음소 경계가 아닙니다.');legend.className='vw-analysis-legend';
 const transport=make('div');transport.className='vw-studio-transport';transport.hidden=true;
 const action=(text,id,fn)=>{const b=make('button',text);b.type='button';b.dataset.studioAction=id;b.onclick=fn;transport.append(b);return b;};
 let loopEnabled=false,variant=true,liveRaf=0,liveCursor=null,seekDrag=false;
 const playA=action('▶ 원본','play-original',()=>play(false)),playB=action('▶ 편집본','play-latest',()=>play(true)),stop=action('■ 정지','stop',()=>{tuning?.pause();timing?.pause();});
 const liveButton=action('▶ 실시간 피치 미리듣기 (실험)', 'play-live',()=>toggleLive(true));
 function toggleLive(explicit=false){
  if(tuning?.livePlaying()){tuning.stopLive();return true;}
  if(!canLive()||!tuning?.canStartLive(explicit))return false;
  if(livePreviewFactory()&&(loopEnabled||timing?.hasChanged()))return previewPrepared();
  timing?.pause();pauseOther();
  const start=livePreviewFactory()&&cursor<(viewMap()?.duration??0)-.004?cursor:0;
  setCursor(start);variant=true;return tuning.startLive(start,explicit);
 }
 liveButton.hidden=true;
 function liveClock(t){
  liveCursor=t;
  if(t===null){if(liveRaf)cancelAnimationFrame(liveRaf);liveRaf=0;return;}
  if(!liveRaf)liveRaf=requestAnimationFrame(()=>{liveRaf=0;if(liveCursor!==null&&!scrub&&!seekDrag)setCursor(liveCursor);});
 }
 function canLive(){return desktopMode()&&liveAvailable()&&!!mapping&&target==='actual'&&!locked()&&(!loopEnabled||!!livePreviewFactory())&&(!timing?.hasEdits()||!!livePreviewFactory());}
 function canPreparedListen(){return !!livePreviewFactory()&&canLive()&&!!tuning?.canStartLive(true);}
 function previewPrepared({range=null,mix=null,at=cursor,loop=loopEnabled}={}){
  if(!canPreparedListen())return false;
  let playback=null,start;
  try{start=studioPlaybackWindow({duration:mapping.duration,cursor:at}).from;if(range||loop){const bounds=range||timing.loopRange();playback=studioPlaybackWindow({duration:mapping.duration,cursor:at,loop:!range&&loop,start:bounds.start,end:bounds.end,audition:!!range});start=playback.from;}}catch(e){status.textContent=e.message;return false;}
  if(tuning.livePlaying()){tuning.stopLive();status.textContent='재생을 정지했습니다. 다시 누르면 새 구간을 재생합니다.';return false;}
  timing.pause();pauseOther();setCursor(start);variant=true;
  return tuning.startLive(start,true,{playback,mix,timingSegments:timing?.hasChanged()?timing.segments():null});
 }
 const auditionButton=action('♪ 음표 듣기','audition-note',()=>auditionSelected());
 const desktopMode=()=>host.closest('dialog')?.dataset.desktopStudio==='true';
 const loopButton=action('반복','loop-toggle',()=>{tuning?.stopLive();loopEnabled=!loopEnabled;loopButton.setAttribute('aria-pressed',String(loopEnabled));liveButton.disabled=!canLive()||!tuning?.canStartLive(true);});loopButton.setAttribute('aria-pressed','false');
 const selectLoop=action('선택 구간 반복','loop-note',()=>{const n=mapping?.notes[selected];if(!n||!timing?.rate())return;const segs=timing.segments(),rate=timing.rate(),a=sourceToDestination(n.scoreStart,segs,rate),b=sourceToDestination(Math.max(n.scoreStart,n.scoreEnd-1/rate),segs,rate)+1/rate;if(b-a>=.05&&b-a<=30){tuning?.stopLive();timing.pause();timing.setLoop(a,b,true);loopEnabled=true;loopButton.setAttribute('aria-pressed','true');liveButton.disabled=!canLive()||!tuning?.canStartLive(true);setCursor(a);}});
 const seek=make('input');seek.type='range';seek.min='0';seek.max='1';seek.step='.01';seek.value='0';seek.setAttribute('aria-label','공통 재생 위치');seek.dataset.studioSeek='';transport.append(seek);
 const stamp=make('output','00:00.00');stamp.dataset.studioClock='';transport.append(stamp);
 const layers={original:true,target:true,measured:true,score:true};const layersBox=make('div');layersBox.className='vw-studio-layers';
 for(const [key,label] of [['original','원본 피치'],['target','목표 피치'],['measured','실제 출력'],['score','악보 기준']]){const l=make('label'),i=make('input');i.type='checkbox';i.checked=true;i.dataset.studioLayer=key;l.append(i,document.createTextNode(label));i.onchange=()=>{layers[key]=i.checked;paint();};layersBox.append(l);}
 tools.append(layersBox);
 const layout=make('div');layout.className='vw-studio-layout';
 const plot=make('div');plot.className='vw-studio-plot';const inspector=make('aside');inspector.className='vw-studio-inspector';inspector.setAttribute('aria-label','선택 음표 Inspector');
 const inspectorTitle=make('h4','NOTE INSPECTOR');inspector.append(inspectorTitle,detail);plot.append(canvas,legend);layout.append(plot,inspector);
 const guide=make('p','통합 도구: 음표 중앙에서 처음 움직인 방향으로 피치 또는 시간 이동 · 가장자리: 길이 조절 · Alt: 미세 조절. 1 통합 / 2 피치 / 3 펜 / 4 드리프트 / 5 모듈레이션 / Space 재생. 시간 변경 뒤 피치 편집 시 최종 시간 편집을 다시 처리해야 합니다.');guide.className='vw-analysis-legend';
 const follow=make('input');follow.type='checkbox';follow.checked=false;follow.dataset.studioFollow='';const followLabel=make('label','재생 따라가기 ');followLabel.append(follow);transport.append(followLabel);
 const focus=action('실제 가창 집중','focus',()=>{const active=host.dataset.audioFocus!=='true';host.dataset.audioFocus=String(active);focus.setAttribute('aria-pressed',String(active));focus.textContent=active?'전체 편집 보기':'실제 가창 집중';paint();timing?.paint();});focus.setAttribute('aria-pressed','false');
 const lines=[make('div'),make('div')];for(const l of lines){l.className='vw-studio-playhead';l.hidden=true;box.append(l);}
 box.tabIndex=0;box.append(head,status,transport,tools,layout,guide);host.append(box);
 const editOrder=createOrderedHistory();
 let ticket=0,source=null,analysis=null,mapping=null,time=null,pending=false,selected=0,minMidi=48,maxMidi=72,tuning=null,timing=null,finalAnalysis=null,cursor=0,smart=null,scrub=null,baseMinMidi=48,baseMaxMidi=72,activeDomain='pitch';
 let target='input',planMap=null,planKey='',planGesture=null,planSelection=new Set(),viewReady=false,planMode='smart',lyricEdit=null,viewContext=null,marquee=null,overviewDrag=null,waveCollapsed=false;
 function samePlanContext(old){const now=planContext();return old.length===now.length&&old.every((v,i)=>v===now[i]);}
 function canvasHeight(){return desktopMode()?Math.max(1,canvas.clientHeight):320;}
 function pitchBottom(){return desktopMode()?Math.max(23,canvasHeight()-(waveCollapsed?8:Math.min(82,Math.max(30,canvasHeight()*.23)))):238;}
 function setWaveCollapsed(value){waveCollapsed=!!value;waveToggle.textContent=waveCollapsed?'파형 펼치기':'파형 접기';waveToggle.setAttribute('aria-pressed',String(waveCollapsed));canvas.dataset.waveCollapsed=String(waveCollapsed);}
 waveToggle.onclick=()=>{if(!viewMap()||smart||scrub||marquee||planGesture)return;setWaveCollapsed(!waveCollapsed);paint();};
 function pitchHeight(){return pitchBottom()-22;}
 function exposeGeometry(){canvas.dataset.logicalHeight=String(canvasHeight());canvas.dataset.pitchTop='22';canvas.dataset.pitchBottom=String(pitchBottom());}
 function reset(){seekDrag=false;editOrder.clear();marquee=null;overviewDrag=null;planGesture=null;host.dataset.audioFocus='false';focus.setAttribute('aria-pressed','false');focus.textContent='실제 가창 집중';finalAnalysis=null;smart=null;scrub=null;if(!desktopMode())cursor=0;loopEnabled=false;variant=true;loopButton.setAttribute('aria-pressed','false');transport.hidden=true;layout.hidden=true;timing?.clear();tuning?.clear();ticket++;source=null;analysis=null;mapping=null;time=null;pending=false;if(!desktopMode())selected=0;canvas.hidden=tools.hidden=true;detail.textContent='';box.dataset.analysisState='empty';status.textContent='보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.';}
 function viewMap(){return desktopMode()&&(target==='input'||!mapping)?planMap||mapping:mapping;}
 function planEditable(){return desktopMode()&&target==='input'&&!!planMap&&canEditPlan()&&!locked();}
 function refreshPlan(){
  if(!desktopMode())return;
  let p=null,k='',t=null;try{p=getPlan();if(p){k=JSON.stringify(p);t=scoreTimeMap(p);}}catch{p=null;k='';}
  const context=planContext();const changedContext=!viewContext||context[0]!==viewContext[0]||context[2]!==viewContext[2]||context[3]!==viewContext[3];if(changedContext){viewReady=false;viewContext=context;planSelection.clear();selected=0;}
  if(k!==planKey||changedContext){lyricEdit=null;lyricForm.hidden=true;planGesture=null;planKey=k;planMap=null;
   if(p&&p.notes.length){planMap={duration:t.tickToSeconds(p.duration),time:t,plan:p,notes:p.notes.map((n,index)=>({index,scoreStart:t.tickToSeconds(n.position),scoreEnd:t.tickToSeconds(n.position+n.duration),tone:n.tone,lyric:n.edit?.lyric??n.lyric,tick:n.position,ticks:n.duration,pitch:n.edit?.pitch||null}))};
    if(!viewReady){let lo=127,hi=0;for(const n of p.notes){lo=Math.min(lo,n.tone);hi=Math.max(hi,n.tone);}baseMinMidi=Math.max(0,lo-7);baseMaxMidi=Math.min(127,hi+7);minMidi=baseMinMidi;maxMidi=baseMaxMidi;chooseSpan('0');pan.value='0';viewReady=true;}
    if(!planMap.notes[selected])selected=0;planSelection=new Set([...planSelection].filter(i=>planMap.notes[i]));if(!planSelection.size)planSelection.add(selected);
   }else{viewReady=false;planSelection.clear();}
  }
  if(viewMap()){tools.hidden=canvas.hidden=layout.hidden=transport.hidden=false;seek.max=String(viewMap().duration);updatePan();setCursor(cursor);}
  else if(!mapping){canvas.hidden=tools.hidden=transport.hidden=layout.hidden=true;}
  if(target==='input'&&planMap){const names=planMap.notes.map(n=>(n.index+1)+' · '+n.lyric+' / '+noteName(n.tone));if(Array.from(note.options).map(n=>n.textContent).join('\n')!==names.join('\n'))note.replaceChildren(...names.map((n,i)=>new Option(n,String(i))));note.value=String(selected);}
  canvas.dataset.editTarget=target;canvas.dataset.planNotes=String(planMap?.notes.length||0);canvas.dataset.planEditable=String(planEditable());planTools.hidden=target!=='input';planSmart.setAttribute('aria-pressed',String(planMode==='smart'));planPen.setAttribute('aria-pressed',String(planMode==='pen'));planCreate.setAttribute('aria-pressed',String(planMode==='create'));planCreate.disabled=!planEditable();planPen.disabled=!planEditable()||!canPitchPlan();planUndo.disabled=planRedo.disabled=!planEditable();if((planMode==='pen'&&planPen.disabled)||(planMode==='create'&&planCreate.disabled))planMode='smart';if(lyricEdit&&(!planEditable()||target!=='input')){lyricEdit=null;lyricForm.hidden=true;}
 }
 function setTarget(next){seekDrag=false;if(next!=='actual')tuning?.stopLive();marquee=null;target=next==='actual'&&mapping?'actual':'input';planGesture=null;refreshPlan();liveButton.disabled=!canLive()||!tuning?.canStartLive(true);if(target==='actual'&&mapping){note.replaceChildren(...mapping.notes.map(n=>new Option((n.index+1)+' · '+n.lyric+' / '+noteName(n.tone),String(n.index))));selected=clamp(selected,0,Math.max(0,mapping.notes.length-1));note.value=String(selected);tuning?.selectMany([...planSelection],selected,false);}paint();return target;}
 function sync(){
  const current=getResult();
  if(source&&source!==current){if(desktopMode())onRetire(source,retirementSnapshot());reset();}if(desktopMode()){if(!mapping)target='input';refreshPlan();paint();}
  liveButton.hidden=!desktopMode()||!liveAvailable();liveButton.disabled=!canLive()||!tuning?.canStartLive(true);if(!desktopMode()||!liveAvailable()||locked()||timing?.hasEdits()&&!livePreviewFactory())tuning?.stopLive();
  run.disabled=pending||locked()||!current||!available()||!!tuning?.hasEdits()||!!timing?.hasEdits();tuning?.sync();timing?.sync();
  playA.disabled=!mapping||locked()||!timingAvailable();playB.disabled=desktopMode()&&livePreviewFactory()?(!mapping||locked()):(!canPreparedListen()&&(playA.disabled||!timing?.latest()));stop.disabled=!mapping;selectLoop.disabled=!mapping||locked();auditionButton.disabled=playA.disabled||(!timing?.latest()&&!canPreparedListen())||!mapping?.notes[selected];
  if(!current&&!pending)status.textContent='보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.';
  else if(current&&!available()&&!analysis&&!pending)status.textContent='실제 음원 분석을 지원하는 5.4 개발 엔진이 필요합니다.';
 }
 function setCursor(t){if(t!==null&&Number.isFinite(t)){cursor=clamp(t,0,viewMap()?.duration||0);seek.value=String(cursor);stamp.value=String(Math.floor(cursor/60)).padStart(2,'0')+':'+(cursor%60).toFixed(2).padStart(5,'0');box.dataset.studioPosition=String(cursor);if(follow.checked&&mapping&&(timing?.playing()||tuning?.livePlaying())){const v=range(),start=Number(pan.value);if(cursor<start||cursor>start+v.span*.95){pan.value=String(clamp(cursor-v.span*.15,0,Number(pan.max)));shareView();}}}drawHeads();}
 function drawHeads(){const b=box.getBoundingClientRect(),v=viewMap()?range():null;const canvases=[canvas,box.querySelector('[data-timing-canvas]')];for(const [i,c] of canvases.entries()){const l=lines[i],ratio=v?visibleTime(cursor,Number(pan.value),v.span):null;if(!c||!c.clientWidth||ratio===null||canvas.hidden){l.hidden=true;continue;}const r=c.getBoundingClientRect(),w=Math.max(280,c.clientWidth),left=48;l.hidden=false;l.style.left=(r.left-b.left+(left+ratio*(w-left-8))*r.width/w)+'px';l.style.top=(r.top-b.top)+'px';l.style.height=r.height+'px';}paintOverview();}
 function auditionSelected(){
  if(!mapping||locked())return;
  const r=noteAuditionWindow(mapping.notes[selected],timing.segments(),timing.rate(),mapping.duration);
  if(!r){status.textContent='현재 음표의 연속된 편집 음원 구간을 확인할 수 없습니다.';return;}
  if(canPreparedListen()){previewPrepared({range:r,at:r.start,loop:false});return;}
  if(!timing?.latest())return;
  tuning?.stopLive();setCursor(r.start);variant=true;void timing.playLatest(true,r.start,{loop:false,range:r});
 }
 function startPlayback(edited){
  if(!mapping||locked())return;
  if(edited&&desktopMode()&&livePreviewFactory()){
   variant=true;
   if(!previewPrepared())status.textContent='편집본 재생을 시작할 수 없습니다. 실제 가창 편집 화면과 분석 상태를 확인해 주세요.';
   return;
  }
  if(edited&&!timing?.latest()){status.textContent='재생할 편집본이 아직 준비되지 않았습니다.';return;}
  tuning?.stopLive();variant=edited;void timing.playLatest(edited,cursor,{loop:loopEnabled});
 }
 function play(edited){if(!mapping||locked())return;if(edited&&livePreviewFactory()&&tuning?.livePlaying()){tuning.stopLive();return;}if(timing?.playingVariant()===edited){timing.pause();return;}startPlayback(edited);}
 function seekTo(sec){if(tuning?.seekLive(sec)){setCursor(sec);return;}const resume=timing?.playing();tuning?.pause();timing?.pause();setCursor(sec);if(resume)startPlayback(variant);}
 seek.onpointerdown=()=>{seekDrag=!!tuning?.livePlaying();};
 seek.onpointercancel=seek.onblur=()=>{seekDrag=false;};
 seek.oninput=()=>{if(seekDrag&&tuning?.livePlaying())setCursor(Number(seek.value));else seekTo(Number(seek.value));};
 seek.onchange=seek.onpointerup=()=>{if(seekDrag){seekDrag=false;seekTo(Number(seek.value));}};
 function chooseSpan(span){const v=String(span);let o=Array.from(zoom.options).find(n=>n.value===v);if(!o){o=new Option(Number(span).toFixed(2)+'초',v);o.dataset.continuous='true';zoom.add(o);}zoom.value=v;for(const n of Array.from(zoom.options))if(n.dataset.continuous==='true'&&n!==o)n.remove();}
 function shareView(){updatePan();if(desktopMode()&&viewMap()){const d=viewMap().duration,p=baseMaxMidi-baseMinMidi;zx.max=String(Math.log2(d/minimumEditorTimeSpan(d)));zy.max=String(Math.log2(p/minimumEditorPitchSpan(p)));zx.value=String(Math.log2(d/range().span));zy.value=String(Math.log2(p/(maxMidi-minMidi)));}timing?.view(zoom.value,Number(pan.value));paint();}
 function changeView(axis,factor,p){if(!desktopMode()||!viewMap()||smart||scrub||planGesture||marquee)return;const span=range().span,pr=maxMidi-minMidi,duration=viewMap().duration;follow.checked=false;
  if(axis==='time'){const u=clamp((p.x-48)/(p.w-56),0,1),at=Number(pan.value)+u*span,next=clamp(span/factor,minimumEditorTimeSpan(duration),duration);chooseSpan(next>=duration?'0':next);updatePan();pan.value=String(clamp(at-u*next,0,Number(pan.max)));}
  else{const u=clamp((pitchBottom()-p.y)/pitchHeight(),0,1),at=minMidi+u*pr,next=clamp(pr/factor,minimumEditorPitchSpan(baseMaxMidi-baseMinMidi),baseMaxMidi-baseMinMidi);minMidi=clamp(at-u*next,0,127-next);maxMidi=minMidi+next;}
  shareView();
 }
 function centerPoint(){return {x:48+(Math.max(280,canvas.clientWidth)-56)/2,y:22+pitchHeight()/2,w:Math.max(280,canvas.clientWidth)};}
 zx.oninput=()=>{if(viewMap())changeView('time',2**Number(zx.value)/(viewMap().duration/range().span),centerPoint());};
 zy.oninput=()=>{if(viewMap())changeView('pitch',2**Number(zy.value)/((baseMaxMidi-baseMinMidi)/(maxMidi-minMidi)),centerPoint());};
 fit.onclick=()=>{if(!viewMap()||smart||scrub||planGesture)return;chooseSpan('0');pan.value='0';minMidi=baseMinMidi;maxMidi=baseMaxMidi;follow.checked=false;shareView();};
 canvas.addEventListener('wheel',e=>{if(!desktopMode()||!viewMap())return;e.preventDefault();if(smart||scrub||planGesture||marquee)return;const p=pointer(e),unit=e.deltaMode===1?16:e.deltaMode===2?160:1;
  if(e.ctrlKey||e.metaKey)changeView('time',Math.exp(-e.deltaY*unit*.002),p);
  else if(e.altKey)changeView('pitch',Math.exp(-e.deltaY*unit*.002),p);
  else{follow.checked=false;if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))pan.value=String(clamp(Number(pan.value)+(e.deltaX||e.deltaY)*unit*range().span/Math.max(1,p.w-56),0,Number(pan.max)));
  else{const pr=maxMidi-minMidi;minMidi=clamp(minMidi+e.deltaY*unit*pr/pitchHeight(),0,127-pr);maxMidi=minMidi+pr;}shareView();}
 },{passive:false});
 let noteProjection=null;
 function displayedNotes(){
  const input=target==='input'||!mapping,key=input?planMap:mapping,layout=input?null:timing?.output(),revision=input?0:tuning?.viewRevision();
  if(noteProjection?.key===key&&noteProjection?.layout===layout&&noteProjection?.revision===revision&&noteProjection?.input===input)return noteProjection.notes;
  let notes=[];
  if(input)notes=(planMap?.notes||[]).map(n=>({index:n.index,start:n.scoreStart,end:n.scoreEnd,midi:n.tone}));
  else{
   const shifts=tuning?.centers(),center=n=>n.centerCents===null?null:n.centerCents/100+(shifts?.get(n.index)||0)/100;
   if(layout&&destinationEditing())notes=mapEditorRegions(mapping.notes,timing.segments(),timing.rate(),center);
   else for(const n of mapping.notes){const midi=center(n);if(midi!==null)notes.push({index:n.index,start:n.scoreStart,end:n.scoreEnd,midi});}
  }
  noteProjection={key,layout,revision,input,notes};return notes;
 }
 function selectedIndices(){return target==='actual'&&mapping?tuning?.selectedIndices()||[]:[...planSelection];}
 function applySelection(indices,primary=indices[0]){
  planSelection=new Set(indices);selected=indices.includes(primary)?primary:(indices[0]??selected);note.value=indices.length?String(selected):'';
  if(target==='actual'&&mapping)tuning?.selectMany(indices,selected,false);
  if(indices.length){selectNote?.(selected);if(target==='actual'&&mapping){timing?.selectSource(mapping.notes[selected].scoreStart);details();}}
  paint();
 }
 let overviewCache=null;
 function paintOverview(){
  if(!desktopMode()||!viewMap()||canvas.hidden)return;
  const w=overview.clientWidth||180,h=overview.clientHeight||26,dpr=Math.min(2,window.devicePixelRatio||1),v=range(),start=Number(pan.value);
  const width=Math.round(w*dpr),height=Math.round(h*dpr);
  if(overview.width!==width||overview.height!==height){overview.width=width;overview.height=height;}
  const c=overview.getContext('2d');if(!c)return;
  const notes=displayedNotes(),lo=baseMinMidi,hi=Math.max(lo+1,baseMaxMidi);
  const key=[notes,w,h,dpr,v.duration,v.span,start,lo,hi,analysis,target];
  if(!overviewCache||key.some((k,i)=>k!==overviewCache.key[i])){
   const layer=overviewCache?.layer||make('canvas');layer.width=width;layer.height=height;
   const bg=layer.getContext('2d');if(!bg)return;
   bg.setTransform(dpr,0,0,dpr,0,0);bg.fillStyle='#303234';bg.fillRect(0,0,w,h);
   if(target==='actual'&&analysis){
    const frames=analysis.frames,mid=h/2;bg.strokeStyle='#cdb78d';bg.beginPath();
    for(let px=0;px<Math.floor(w);px++){
     const a=Math.floor(px*frames.length/w),b=Math.min(frames.length,Math.max(a+1,Math.floor((px+1)*frames.length/w)));
     let min=0,max=0;for(let k=a;k<b;k++){min=Math.min(min,frames[k][1]);max=Math.max(max,frames[k][2]);}
     bg.moveTo(px+.5,mid-max*(mid-2));bg.lineTo(px+.5,mid-min*(mid-2));
    }
    bg.stroke();
   }else{bg.fillStyle='#baa481';for(const n of notes){const y=clamp((hi-n.midi)/(hi-lo)*(h-8),0,h-8)+3;bg.fillRect(n.start/v.duration*w,y,Math.max(1,(n.end-n.start)/v.duration*w),3);}}
   bg.fillStyle='#d1a66c35';bg.fillRect(start/v.duration*w,1,v.span/v.duration*w,h-2);bg.strokeStyle='#8d633b';bg.strokeRect(start/v.duration*w+.5,1.5,Math.max(1,v.span/v.duration*w-1),h-3);
   overviewCache={key,layer};
  }
  c.setTransform(1,0,0,1,0,0);c.drawImage(overviewCache.layer,0,0);
  c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle='#dbbe87';c.fillRect(clamp(cursor/v.duration*w,0,w-1),0,1,h);
  const count=String(selectedIndices().length);
  if(overview.dataset.start!==String(start))overview.dataset.start=String(start);
  if(overview.dataset.span!==String(v.span))overview.dataset.span=String(v.span);
  if(selectionCount.dataset.count!==count){selectionCount.value=count+'개 선택';selectionCount.dataset.count=count;fitSelection.disabled=count==='0';}
 }
 function overviewPan(e,center){if(!viewMap()||smart||scrub||planGesture||marquee)return;const r=overview.getBoundingClientRect(),v=range(),t=clamp((e.clientX-r.left)/r.width,0,1)*v.duration;pan.value=String(clamp(t-(center?v.span/2:overviewDrag.offset),0,Number(pan.max)));follow.checked=false;shareView();}
 overview.addEventListener('pointerdown',e=>{if(e.button!==0||!viewMap()||smart||scrub||planGesture||marquee)return;const r=overview.getBoundingClientRect(),v=range(),t=clamp((e.clientX-r.left)/r.width,0,1)*v.duration,start=Number(pan.value),inside=t>=start&&t<=start+v.span;overviewDrag={id:e.pointerId,offset:inside?t-start:v.span/2};overview.setPointerCapture(e.pointerId);overview.focus({preventScroll:true});overviewPan(e,!inside);e.preventDefault();});
 overview.addEventListener('pointermove',e=>{if(overviewDrag?.id===e.pointerId)overviewPan(e,false);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])overview.addEventListener(ev,()=>{overviewDrag=null;});
 overview.addEventListener('keydown',e=>{if(!viewMap()||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const v=range();pan.value=String(clamp(e.key==='Home'?0:e.key==='End'?v.duration-v.span:Number(pan.value)+(e.key==='ArrowLeft'?-1:1)*v.span/4,0,Number(pan.max)));follow.checked=false;shareView();e.preventDefault();e.stopPropagation();});
 fitSelection.onclick=()=>{if(!viewMap()||smart||scrub||planGesture||marquee)return;const ids=new Set(selectedIndices()),v=range(),w=fitNoteWindow(displayedNotes().filter(n=>ids.has(n.index)),v.duration,baseMaxMidi-baseMinMidi);if(!w)return;chooseSpan(w.span);minMidi=w.minMidi;maxMidi=w.maxMidi;updatePan();pan.value=String(w.start);follow.checked=false;shareView();};
 function paintMarquee(c){if(!marquee)return;const a=marquee.from,b=marquee.to;c.save();c.beginPath();c.rect(48,22,a.w-56,pitchHeight());c.clip();c.fillStyle='#72977d30';c.strokeStyle='#567b60';c.setLineDash([4,3]);c.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(a.x-b.x),Math.abs(a.y-b.y));c.strokeRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(a.x-b.x),Math.abs(a.y-b.y));c.restore();}
 function beginMarquee(e,p){marquee={id:e.pointerId,from:p,to:p,source,planKey,prior:e.shiftKey||e.ctrlKey||e.metaKey?selectedIndices():[]};canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});e.preventDefault();}
 function beginScrub(e,p){scrub={id:e.pointerId,resume:!!timing?.playing(),live:!!(livePreviewFactory()&&tuning?.livePlaying()),before:cursor,source};follow.checked=false;if(!scrub.live)tuning?.pause();timing?.pause();canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});setCursor(p.sec);e.preventDefault();}
 function onPlayhead(p){const ratio=visibleTime(cursor,Number(pan.value),p.v.span);return ratio!==null&&Math.abs(p.x-(48+ratio*(p.w-56)))<=5;}
 function range(){const duration=viewMap().duration,span=Number(zoom.value)||duration;return {span:Math.min(span,duration),duration};}
 function updatePan(){if(!viewMap())return;const {span,duration}=range();pan.max=String(Math.max(0,duration-span));pan.value=String(clamp(Number(pan.value),0,Number(pan.max)));pan.disabled=Number(pan.max)===0;}
 function details(){
  const n=mapping?.notes[selected];if(!n)return;
  const observed=n.centerCents===null?'미검출':(n.centerCents/100).toFixed(2)+' MIDI / '+(n.deviationCents>=0?'+':'')+n.deviationCents.toFixed(1)+' cents';
  detail.textContent=(n.index+1)+'번 '+n.lyric+' · 악보 '+noteName(n.tone)+' · 실제 '+observed+' · 유성음 '+Math.round(n.voicedCoverage*100)+'% · '+(n.voicedStart===null?'유성음 경계 없음':n.voicedStart.toFixed(2)+'–'+n.voicedEnd.toFixed(2)+'초')+' · Drift '+(n.driftCents===null?'—':n.driftCents.toFixed(1)+' ct')+' · 변동 RMS '+(n.modulationRmsCents===null?'—':n.modulationRmsCents.toFixed(1)+' ct')+' · '+({observed:'관측',uncertain:'불확실',unvoiced:'무성음/미검출'}[n.quality]);
 }
 function drawSelectionHandles(c,notes,x,y,height,left,right,top,bottom,ids){c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();c.fillStyle='#9d6337';for(const n of notes){if(!ids.has(n.index))continue;const a=x(n.start),b=x(n.end),cy=y(n.midi);if(b-a<10||cy+height/2<top||cy-height/2>bottom)continue;const h=Math.max(3,height*.7);c.fillRect(a+1,cy-h/2,3,h);c.fillRect(b-4,cy-h/2,3,h);}c.restore();}
 function paintPlan(){
  if(!planMap||canvas.hidden)return;
  const w=Math.max(280,canvas.clientWidth),h=canvasHeight(),dpr=Math.min(2,window.devicePixelRatio||1),left=48,right=w-8,top=22,bottom=pitchBottom(),span=range().span,start=Number(pan.value),row=(bottom-top)/(maxMidi-minMidi),bh=row*.82;
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);const c=canvas.getContext('2d');if(!c)return;c.scale(dpr,dpr);
  const axes=editorTransform({left,right,top,bottom,start,span,minMidi,maxMidi});if(!axes)return;const {x,y}=axes;
  c.fillStyle='#f3f4f2';c.fillRect(0,0,w,h);c.font=desktopMode()?'12px system-ui':'10px system-ui';
  for(let m=Math.ceil(minMidi);m<=Math.floor(maxMidi);m++){const yy=y(m);if([1,3,6,8,10].includes(m%12)){c.fillStyle='#e1e4e2';c.fillRect(left,yy-row/2,right-left,row);}c.strokeStyle=desktopMode()?'#d0cabd':'#dbe1d7';c.beginPath();c.moveTo(left,yy);c.lineTo(right,yy);c.stroke();c.fillStyle='#51655a';c.fillText(noteName(m),4,yy+3);}
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  for(const m of planMap.plan.measures||[]){const t=planMap.time.tickToSeconds(m.start);if(t<start||t>start+span)continue;c.strokeStyle='#b8c7b9';c.beginPath();c.moveTo(x(t),top);c.lineTo(x(t),bottom);c.stroke();}
  if(mapping&&analysis&&layers.original){c.strokeStyle='#779d80';c.lineWidth=1.2;c.beginPath();let prev=false;for(let i=Math.max(0,Math.floor(start*100));i<Math.min(analysis.frames.length,Math.ceil((start+span)*100));i++){const hz=analysis.frames[i][0];if(!hz){prev=false;continue;}if(prev)c.lineTo(x(i/100),y(midiFromHz(hz)));else c.moveTo(x(i/100),y(midiFromHz(hz)));prev=true;}c.stroke();}
  for(const n of planMap.notes){const d=planGesture?.indices?.includes(n.index)?planGesture.delta:null,t=planMap.time,st=d?t.tickToSeconds(n.tick+d.position):n.scoreStart,en=d?t.tickToSeconds(n.tick+n.ticks+d.position+d.duration):n.scoreEnd,m=n.tone+(d?.tone||0),xx=x(st),ww=Math.max(1,x(en)-xx),yy=y(m);
   if(xx+ww<left||xx>right||yy+bh/2<top||yy-bh/2>bottom)continue;const sel=planSelection.has(n.index);c.fillStyle=sel?'#ffc578':'#e6a35b';c.strokeStyle=sel?'#743f18':'#a36631';c.beginPath();c.roundRect(xx,yy-bh/2,ww,bh,Math.min(4,ww/2,bh/2));c.fill();c.stroke();if(ww>14){c.fillStyle='#365841';c.fillText(n.lyric,xx+3,yy+3);}
  }
  if(planGesture?.kind==='create'&&planGesture.draft){const n=planGesture.draft,t=planMap.time,xx=x(t.tickToSeconds(n.position)),ww=x(t.tickToSeconds(n.position+n.duration))-xx,yy=y(n.tone),blocked=planMap.notes.some(m=>n.position<m.tick+m.ticks&&n.position+n.duration>m.tick);c.fillStyle=blocked?'#e4b5b5':'#e0b58c';c.strokeStyle=blocked?'#a33b3b':'#9d6337';c.fillRect(xx,yy-bh/2,ww,bh);c.strokeRect(xx,yy-bh/2,ww,bh);}
  for(const n of planMap.notes){const pts=planGesture?.kind==='curve'&&planGesture.n.index===n.index?drawPitchStroke([...planGesture.samples.values()]):n.pitch;if(!pts?.length)continue;c.strokeStyle='#a5683c';c.lineWidth=1.5;c.beginPath();pts.forEach((p,i)=>{const xx=x(planMap.time.tickToSeconds(n.tick+n.ticks*p.at/100)),yy=y(n.tone+p.cents/100);if(i)c.lineTo(xx,yy);else c.moveTo(xx,yy);});c.stroke();}
  c.restore();if(desktopMode())drawSelectionHandles(c,displayedNotes(),x,y,bh,left,right,top,bottom,planSelection);c.fillStyle='#52665b';for(const [i,m] of (planMap.plan.measures||[]).entries()){const t=planMap.time.tickToSeconds(m.start);if(t>=start&&t<=start+span)c.fillText(String(planMap.plan.startMeasure+i),clamp(x(t),left,right-20),12);}
  if(!waveCollapsed)c.fillText(mapping&&analysis?'입력 음표 · 녹색 곡선은 원본 실제 분석':'입력 음표 · 실제 음원 분석 전',left,(bottom+h)/2);
  exposeGeometry();canvas.dataset.viewSpan=String(span);canvas.dataset.viewStart=String(start);canvas.dataset.pitchMin=String(minMidi);canvas.dataset.pitchMax=String(maxMidi);canvas.dataset.blockHeight=String(bh);canvas.dataset.planPreview=String(!!planGesture?.delta||!!planGesture?.draft);paintMarquee(c);drawHeads();
 }
 function drawDetectedSpans(c,frames,start,end,x,cy,height,outline=false){
  for(const {from,to} of voicedNoteSpans(frames,start,end)){
   drawObservedBlob(c,frames,from,to,x(from),x(to),cy,height);
   if(outline)c.stroke();
  }
 }
 function drawObservedBlob(c,frames,start,end,a,b,cy,height){
  const width=Math.max(1,b-a),env=width>=8?noteEnvelope(frames,start,end,Math.min(32,Math.ceil(width/6))):[];
  c.beginPath();
  if(!env.length)c.roundRect(a,cy-height/2,width,height,Math.min(5,width/2,height/2));
  else {
   const point=(amp,i,sign)=>c.lineTo(a+i*width/(env.length-1),cy+sign*amp*height/2);
   c.moveTo(a,cy-env[0]*height/2);
   env.forEach((amp,i)=>point(amp,i,-1));
   for(let i=env.length-1;i>=0;i--)point(env[i],i,1);
   c.closePath();
  }
  c.fill();
 }
 function paint(){
  if(desktopMode()&&(target==='input'||!analysis||!mapping)){paintPlan();return;}
  if(!analysis||!mapping||canvas.hidden)return;
  const cssW=Math.max(280,canvas.clientWidth),cssH=canvasHeight(),dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(cssW*dpr);canvas.height=Math.round(cssH*dpr);const c=canvas.getContext('2d');if(!c)return;c.scale(dpr,dpr);
  const left=48,right=cssW-8,top=22,bottom=pitchBottom(),waveMid=(bottom+cssH)/2+2,span=range().span,start=Number(pan.value),end=start+span;
  const axes=editorTransform({left,right,top,bottom,start,span,minMidi,maxMidi});if(!axes)return;const {x,y}=axes;
  const blockHeight=desktopMode()?(bottom-top)/(maxMidi-minMidi)*.82:16;
  if(desktopMode()){exposeGeometry();canvas.dataset.viewSpan=String(span);canvas.dataset.viewStart=String(start);canvas.dataset.pitchMin=String(minMidi);canvas.dataset.pitchMax=String(maxMidi);canvas.dataset.blockHeight=String(blockHeight);}
  c.fillStyle=desktopMode()?'#ece8db':'#fafaf5';c.fillRect(0,0,cssW,cssH);c.font=desktopMode()?'12px system-ui':'10px system-ui';
  for(let m=Math.ceil(minMidi);m<=Math.floor(maxMidi);m++){const yy=y(m);if([1,3,6,8,10].includes(m%12)){c.fillStyle=desktopMode()?'#dcd7c9':'#e8ece4';c.fillRect(left,yy-(bottom-top)/(maxMidi-minMidi)/2,right-left,(bottom-top)/(maxMidi-minMidi));}c.strokeStyle=desktopMode()?'#d0cabd':'#dbe1d7';c.beginPath();c.moveTo(left,yy);c.lineTo(right,yy);c.stroke();if(m%12===0||maxMidi-minMidi<=24){c.fillStyle='#51655a';c.fillText(noteName(m),4,yy+3);}}
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  for(const n of mapping.notes){if(n.scoreEnd<=start||n.scoreStart>=end)continue;
   const xx=x(n.scoreStart),ww=Math.max(1,x(n.scoreEnd)-xx),yy=y(n.tone);
   if(layers.score){if(desktopMode()){c.fillStyle='#baae952c';c.fillRect(xx,yy-blockHeight/2,ww,blockHeight);}c.setLineDash([3,3]);c.strokeStyle='#7a927e';c.strokeRect(xx,yy-(desktopMode()?blockHeight:12)/2,ww,desktopMode()?blockHeight:12);c.setLineDash([]);}
   if(n.voicedStart!==null&&n.centerCents!==null){const a=x(n.voicedStart),b=x(n.voicedEnd),cy=y(n.centerCents/100),height=desktopMode()?blockHeight:clamp(7+n.peak*23,8,30);
    c.fillStyle=destinationEditing()?'#e2e5dc':(desktopMode()?tuning?.selectedIndices().includes(n.index):n.index===selected)?(desktopMode()?'#ba9460':'#b4d499'):n.quality==='observed'?(desktopMode()?'#9a9181':'#c9dbc2'):'#ded6ba';
    if(desktopMode())drawDetectedSpans(c,analysis.frames,n.voicedStart,n.voicedEnd,x,cy,height);else{c.beginPath();c.roundRect(a,cy-height/2,Math.max(1,b-a),height,Math.min(5,Math.max(0,(b-a)/2)));c.fill();}
    c.fillStyle='#365841';if(b-a>14)c.fillText(n.lyric,a+3,cy+3);}
  }
  const lo=Math.max(0,Math.floor(start*100)),hi=Math.min(analysis.frames.length,Math.ceil(end*100)+1);
  const singleCurve=tuning?.expressionMode()===true;
  canvas.dataset.pitchTrace=singleCurve?'current':'layers';
  if(!singleCurve&&layers.original){c.strokeStyle='#26774c';c.lineWidth=1.35;c.beginPath();
  const trace=destinationTimeline()?.slices(start,end,0,analysis.frames.length/100)||[{from:start,to:end,x:t=>t}];
  for(const a of trace)forEachVoicedRun(analysis.frames,a.from,a.to,(i,hz,first)=>{
   const xx=x(a.x(i/100)),yy=y(midiFromHz(hz));if(first)c.moveTo(xx,yy);else c.lineTo(xx,yy);
  });c.stroke();}c.restore();
  c.fillStyle='#53645a';c.fillText('초',5,12);if(!desktopMode()||!waveCollapsed){c.fillText('WAV',4,waveMid+3);
  c.strokeStyle='#a9b7a7';c.beginPath();c.moveTo(left,waveMid);c.lineTo(right,waveMid);c.stroke();
  c.strokeStyle=desktopMode()?'#676558':'#63936c';c.lineWidth=1;
  // Aggregate true min/max per screen pixel (never replace with interpolated samples).
  for(let px=0;px<Math.ceil(right-left);px++){const i0=Math.max(0,Math.floor((start+span*px/(right-left))*100)),i1=Math.min(analysis.frames.length,Math.max(i0+1,Math.ceil((start+span*(px+1)/(right-left))*100)));if(i1<=i0)continue;let low=1,high=-1;for(let i=i0;i<i1;i++){low=Math.min(low,analysis.frames[i][1]);high=Math.max(high,analysis.frames[i][2]);}c.beginPath();c.moveTo(left+px,waveMid-high*Math.max(0,Math.min(30,(cssH-bottom)/2-4)));c.lineTo(left+px,waveMid-low*Math.max(0,Math.min(30,(cssH-bottom)/2-4)));c.stroke();}
  }
  const step=span<=1?.2:span<=4?1:span<=10?2:Math.max(5,Math.ceil(span/6/5)*5);c.fillStyle='#52665b';
  for(let s=Math.ceil(start/step)*step;s<=end+1e-8;s+=step){c.fillText(s.toFixed(step<1?1:0),clamp(x(s),left,right-20),12);}
  tuning?.draw(c,{width:cssW,height:desktopMode()?cssH:undefined,left,right,top,bottom,minMidi,maxMidi,span,start});
  if(finalAnalysis&&layers.measured){
   if(!singleCurve){c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();c.strokeStyle='#3153a0';c.lineWidth=1.5;c.beginPath();let last=false;for(let i=lo;i<Math.min(hi,finalAnalysis.frames.length);i++){const hz=finalAnalysis.frames[i][0];if(!hz){last=false;continue;}if(last)c.lineTo(x(i/100),y(midiFromHz(hz)));else c.moveTo(x(i/100),y(midiFromHz(hz)));last=true;}c.stroke();c.restore();}
   if(!desktopMode()||!waveCollapsed){c.strokeStyle='#3153a0';for(let px=0;px<Math.ceil(right-left);px++){let a=Math.max(0,Math.floor((start+span*px/(right-left))*100)),b=Math.min(finalAnalysis.frames.length,Math.max(a+1,Math.ceil((start+span*(px+1)/(right-left))*100))),low=1,high=-1;if(b<=a)continue;for(let i=a;i<b;i++){low=Math.min(low,finalAnalysis.frames[i][1]);high=Math.max(high,finalAnalysis.frames[i][2]);}c.beginPath();c.moveTo(left+px,waveMid-high*Math.max(0,Math.min(30,(cssH-bottom)/2-4)));c.lineTo(left+px,waveMid-low*Math.max(0,Math.min(30,(cssH-bottom)/2-4)));c.stroke();}}
  }
  if(destinationEditing()){
   c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
   const selectedSet=new Set(tuning?.selectedIndices()||[]);
   for(const n of displayedNotes()){
    if(n.end<=start||n.start>=end)continue;
    const xx=x(n.start),w=Math.max(1,x(n.end)-xx),yy=y(n.midi),active=selectedSet.has(n.index);
    if(layers.score){c.fillStyle='#baae952c';c.fillRect(xx,yy-blockHeight/2,w,blockHeight);c.strokeStyle='#7a927e';c.setLineDash([3,3]);c.strokeRect(xx,yy-blockHeight/2,w,blockHeight);c.setLineDash([]);}
    c.fillStyle=active?'#ba9460':'#9a9181';c.strokeStyle=active?'#743f18':'#655e52';
    drawDetectedSpans(c,finalAnalysis.frames,n.start,n.end,x,yy,blockHeight,true);
    if(w>14){c.fillStyle='#365841';c.fillText(mapping.notes[n.index].lyric,xx+3,yy+3);}
   }
   c.restore();
  }
  if(smart?.kind){c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();c.strokeStyle='#926833';c.lineWidth=2;const ids=new Set(smart.indices||[smart.note.index]),preview=desktopMode()&&ids.size>1?displayedNotes().filter(n=>ids.has(n.index)):[{start:destinationEditing()?start+(smart.left-left)/(right-left)*span:smart.note.scoreStart,end:destinationEditing()?start+(smart.right-left)/(right-left)*span:smart.note.scoreEnd,midi:smart.note.centerCents/100+tuning.center(smart.note.index)/100}];for(const n of preview)c.strokeRect(x(n.start)+((smart.kind==='move'||smart.kind==='left')?smart.dx:0),y(n.midi)+(smart.kind==='pitch'?smart.dy:0)-blockHeight/2,Math.max(1,x(n.end)-x(n.start)+(smart.kind==='left'?-smart.dx:smart.kind==='right'?smart.dx:0)),blockHeight);c.restore();}
  if(finalAnalysis&&layers.measured&&timing?.rate()){
   c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();c.strokeStyle='#3153a0';c.lineWidth=.8;c.setLineDash([2,3]);const rate=timing.rate();for(const s of timing.segments()){if(s.at===s.start&&s.length===s.end-s.start)continue;const a=s.at/rate,b=(s.at+s.length)/rate,vals=finalAnalysis.frames.slice(Math.ceil(a*100),Math.floor(b*100)).filter(f=>f[0]).map(f=>midiFromHz(f[0])).sort((x,y)=>x-y);if(vals.length)c.strokeRect(x(a),y(vals[Math.floor(vals.length/2)])-7,Math.max(1,x(b)-x(a)),14);}c.restore();
  }
  if(desktopMode())drawSelectionHandles(c,displayedNotes(),x,y,blockHeight,left,right,top,bottom,new Set(selectedIndices()));
  box.dataset.studioFinal=String(!!finalAnalysis);paintMarquee(c);drawHeads();
  box.dataset.analysisVoiced=String(analysis.frames.filter(r=>r[0]>0).length);box.dataset.analysisMapped=String(mapping.notes.length);
 }
 function show(a,plan){
  const keep=desktopMode()&&viewReady?{min:minMidi,max:maxMidi,baseMin:baseMinMidi,baseMax:baseMaxMidi,zoom:zoom.value,pan:pan.value,cursor,selected}:null;
  analysis=a;mapping=mapAnalysisToScore(a,plan);time=scoreTimeMap(plan);
  let lo=127,hi=0;for(const n of mapping.notes){lo=Math.min(lo,n.tone);hi=Math.max(hi,n.tone);}for(const r of a.frames){if(r[0]){const m=midiFromHz(r[0]);lo=Math.min(lo,m);hi=Math.max(hi,m);}}
  minMidi=Math.max(0,Math.floor(lo)-3);maxMidi=Math.min(127,Math.ceil(hi)+3);if(maxMidi-minMidi<12){minMidi=Math.max(0,minMidi-3);maxMidi=Math.min(127,maxMidi+3);}
  baseMinMidi=minMidi;baseMaxMidi=maxMidi;zx.value=zy.value='0';
  note.replaceChildren();for(const n of mapping.notes)note.add(new Option((n.index+1)+' · '+n.lyric+' / '+noteName(n.tone),String(n.index)));
  selected=0;note.value='0';zoom.value='0';pan.value='0';if(keep){minMidi=keep.min;maxMidi=keep.max;baseMinMidi=keep.baseMin;baseMaxMidi=keep.baseMax;selected=clamp(keep.selected,0,Math.max(0,mapping.notes.length-1));note.value=String(selected);chooseSpan(keep.zoom);pan.max=String(Math.max(0,mapping.duration-(Number(keep.zoom)||mapping.duration)));pan.value=keep.pan;}if(desktopMode()){target='actual';const v=desktopPitchWindow({min:minMidi,max:maxMidi,baseMin:baseMinMidi,baseMax:baseMaxMidi,observed:mapping.notes.filter(n=>n.centerCents!==null).map(n=>n.centerCents/100)});minMidi=v.min;maxMidi=v.max;baseMinMidi=v.baseMin;baseMaxMidi=v.baseMax;}tools.hidden=canvas.hidden=transport.hidden=layout.hidden=false;seek.max=String(mapping.duration);setCursor(keep?.cursor||0);updatePan();details();tuning?.bind(source,a,mapping);timing?.bind(source);if(keep)tuning?.selectMany([...planSelection],selected,false);shareView();
 }
 run.onclick=async()=>{
  const captured=getResult();if(!captured||locked()||pending||!available()||tuning?.hasEdits()||timing?.hasEdits())return;
  reset();source=captured;const stamp=++ticket;pending=true;box.dataset.analysisState='pending';status.textContent='WORLD로 실제 음원을 분석하는 중…';sync();
  try{
   const hash=await sha256(captured.bytes);
   if(stamp!==ticket||captured!==getResult())return;
   const res=await request('/analyze',{method:'POST',headers:{'Content-Type':'audio/wav'},body:captured.bytes});
   if(!res.ok)throw Error('분석 요청 실패 ('+res.status+')');
   const json=validateAnalysis(await res.json());if(json.sourceSha256!==hash)throw Error('음원 해시 불일치');
   if(stamp!==ticket||captured!==getResult())return;
   show(json,captured.plan);box.dataset.analysisState='ready';box.dataset.analysisCache=res.headers.get('X-JWOO-Analysis-Cache')||'unknown';
   status.textContent='실제 음원 분석 완료 · '+mapping.duration.toFixed(2)+'초 · '+(box.dataset.analysisCache==='hit'?'분석 캐시 재사용':'WORLD DIO + StoneMask');
  }catch(e){if(stamp===ticket){box.dataset.analysisState='error';status.textContent=e.message;}}
  finally{if(stamp===ticket){pending=false;sync();}}
 };
 zoom.onchange=shareView;pan.oninput=shareView;
 note.onchange=()=>{selected=Number(note.value);if(desktopMode()&&target==='input'){planSelection=new Set([selected]);selectNote?.(selected);paint();return;}if(tuningAvailable())tuning?.select(selected);else selectNote?.(selected);details();if(mapping){const n=mapping.notes[selected];pan.value=String(clamp(n.scoreStart-range().span/4,0,Number(pan.max)));shareView();}};
 canvas.onclick=e=>{if((desktopMode()&&target==='input')||!mapping||tuningAvailable())return;const b=canvas.getBoundingClientRect(),s=Number(pan.value)+(e.clientX-b.left-48)/Math.max(1,b.width-56)*range().span;const n=mapping.notes.find(v=>s>=v.scoreStart&&s<v.scoreEnd);if(n){selected=n.index;note.value=String(selected);selectNote?.(selected);details();paint();}};
 function historyDomain(domain){return domain==='timing'?timing:tuning;}
 function canHistory(dir,fallback){
  const domain=desktopMode()&&editOrder.known?editOrder.peek(dir):fallback;
  return !!domain&&!!historyDomain(domain)?.canStep(dir);
 }
 function editHistory(dir,fallback){
  if(!canHistory(dir,fallback))return false;
  const moved=desktopMode()&&editOrder.known?editOrder.travel(dir,(domain,action)=>historyDomain(domain)[action]()):historyDomain(fallback)[dir]();
  if(moved){if(desktopMode()&&livePreviewFactory())variant=true;tuning?.sync();timing?.sync();paint();}
  return moved;
 }
 tuning=mountTuningControls({host:inspector,canvas,request,available:tuningAvailable,locked,setLock,saveTuned,repaint:paint,onClock:setCursor,displayTimeline:destinationTimeline,professionalDesktop:desktopMode,liveOptions:()=>({enabled:canLive(),onClock:liveClock,makePreview:livePreviewFactory(),renderer:{engineOrigin:liveEngineOrigin}}),onCommit:()=>{if(desktopMode()){editOrder.record('pitch');if(livePreviewFactory())variant=true;}},deferRender:()=>desktopMode()&&!!livePreviewFactory(),onPreparedListen:()=>previewPrepared({loop:false}),onOutputState,onHistory:dir=>editHistory(dir,'pitch'),canUseHistory:dir=>canHistory(dir,'pitch'),layers:()=>({...layers,measured:layers.measured&&!finalAnalysis}),geometry:()=>{if(!mapping||canvas.hidden||(desktopMode()&&target==='input'))return null;const width=Math.max(280,canvas.clientWidth);return {width,height:canvasHeight(),left:48,right:width-8,top:22,bottom:pitchBottom(),minMidi,maxMidi,start:Number(pan.value),span:range().span};},onSelect:i=>{activeDomain='pitch';if(desktopMode())planSelection=new Set(tuning.selectedIndices());selected=i;note.value=String(i);selectNote?.(i);timing?.selectSource(mapping.notes[i].scoreStart);details();}});
 timing=mountTimingPanel({host:plot,getBase:()=>tuning?.base(),canPrepareBase:()=>!!tuning?.canPrepareOutput(),prepareBase:()=>tuning?.prepareOutput(),deferRender:()=>desktopMode()&&!!livePreviewFactory(),onPreparedListen:({range,loop})=>previewPrepared({range:loop?null:range,at:range.start,loop}),onPreparedStop:()=>tuning?.stopLive(),preparedPlaying:()=>!!tuning?.livePlaying(),sourceAnalysis:()=>analysis,onOutputState,request,available:timingAvailable,locked,setLock,saveTuned,pauseOther:()=>{tuning?.pause();pauseOther();},onClock:setCursor,onCommit:()=>{tuning?.stopLive();if(desktopMode()){editOrder.record('timing');if(livePreviewFactory())variant=true;}},onHistory:dir=>editHistory(dir,'timing'),canUseHistory:dir=>canHistory(dir,'timing'),onOutput:a=>{finalAnalysis=a;paint();},onView:(z,p)=>{chooseSpan(z);updatePan();pan.value=String(clamp(p,0,Number(pan.max)));paint();},onSelect:s=>{activeDomain='timing';const n=mapping?.notes.find(n=>s>=n.scoreStart&&s<n.scoreEnd);if(n){selected=n.index;note.value=String(selected);planSelection=new Set([selected]);tuning?.select(selected,false,false);selectNote?.(selected);details();paint();}}});
 function destinationEditing(){return desktopMode()&&!!finalAnalysis&&!!timing?.valid();}
 let cachedTimelineOutput,cachedTimeline;
 function destinationTimeline(){
  if(!destinationEditing())return null;
  const output=timing.output();
  if(cachedTimelineOutput!==output){cachedTimelineOutput=output;cachedTimeline=editorDestinationTimeline(timing.segments(),timing.rate());}
  return cachedTimeline;
 }
 function hitAt(sec){return studioNoteHit(sec,mapping.notes,timing.segments(),timing.rate(),destinationEditing());}
 function pointer(e){
  const r=canvas.getBoundingClientRect(),w=Math.max(280,canvas.clientWidth),v=range();
  const p=editorClientPoint(e,r,{width:w,height:canvasHeight(),left:48,right:w-8,top:22,bottom:pitchBottom(),start:Number(pan.value),span:v.span,minMidi,maxMidi});
  return {...(p||{x:NaN,y:NaN,sec:NaN,m:NaN}),w,v};
 }
 function smartPitchDelta(g,fine){const step=fine?1:10;return Math.round(-g.dy*g.pitchScale*100/step)*step;}
 function cancelSmart(){if(!smart)return;const g=smart;smart=null;if(g.previewed)tuning.cancelShift();canvas.dataset.smartGesture='cancelled';if(canvas.hasPointerCapture(g.id))canvas.releasePointerCapture(g.id);paint();}
 function gestureThreshold(){return desktopMode()?desktopDragThreshold(pitchHeight()/(maxMidi-minMidi)):4;}
 canvas.addEventListener('pointerdown',e=>{if(!viewMap()||e.button!==0||locked()||scrub||smart||planGesture||marquee)return;const p=pointer(e);if(p.y<22){if(!desktopMode()){seekTo(p.sec);return;}if(p.x<48||p.x>p.w-8)return;beginScrub(e,p);return;}if(desktopMode()&&target==='input'){if(p.y>pitchBottom()||p.x<48||p.x>p.w-8)return;if(planMode==='create'){if(!planEditable()||!planMap||p.sec<0||p.sec>=planMap.duration)return;planGesture={id:e.pointerId,kind:'create',p,to:p,key:planKey,context:planContext()};canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});e.preventDefault();paint();return;}const n=planMap?.notes.find(n=>p.sec>=n.scoreStart&&p.sec<=n.scoreEnd&&Math.abs(p.m-n.tone)<=(planMode==='pen'?2.2:.5));if(!n){if(planMode==='smart'){if(onPlayhead(p)&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)beginScrub(e,p);else beginMarquee(e,p);}return;}selected=n.index;note.value=String(selected);if(e.shiftKey||e.ctrlKey||e.metaKey){if(planSelection.has(selected))planSelection.delete(selected);else planSelection.add(selected);applySelection([...planSelection],selected);return;}if(!planSelection.has(selected))planSelection=new Set([selected]);selectNote?.(selected);if(!planEditable()){paint();onPlanMessage('음표 편집 불가: 보컬 연결 또는 기존 음원 편집 보존 상태를 확인하세요.');return;}if(planMode==='pen'){if(!canPitchPlan())return;const sample=planPitchSample(n,p);planGesture={id:e.pointerId,n,kind:'curve',p,samples:new Map([[sample.at,sample]]),key:planKey,context:planContext()};canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});e.preventDefault();paint();return;}const x=s=>48+(s-Number(pan.value))/p.v.span*(p.w-56);planGesture={id:e.pointerId,n,indices:[...planSelection],p,left:x(n.scoreStart),right:x(n.scoreEnd),kind:gestureKind({x:p.x,left:x(n.scoreStart),right:x(n.scoreEnd)}),key:planKey,context:planContext()};canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});e.preventDefault();paint();return;}if(tuning.mode()!=='smart'||!tuning.canEdit()||p.y>pitchBottom()){canvas.dataset.smartGesture='blocked';return;}const hit=hitAt(p.sec),n=hit?.note;if(!n||n.centerCents===null||Math.abs(p.m-n.centerCents/100-tuning.center(n.index)/100)>(desktopMode()?Math.max(.5,1.5*(maxMidi-minMidi)/pitchHeight()):1.5)){canvas.dataset.smartGesture='miss';if(desktopMode()&&p.x>=48&&p.x<=p.w-8&&p.y>=22){if(onPlayhead(p)&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)beginScrub(e,p);else beginMarquee(e,p);}return;}
  const multi=e.ctrlKey||e.metaKey||e.shiftKey;if(multi){tuning.select(n.index,true);planSelection=new Set(tuning.selectedIndices());paint();return;}if(desktopMode()&&tuning.selectedIndices().includes(n.index))applySelection(tuning.selectedIndices(),n.index);else tuning.select(n.index,false);const x=s=>48+(s-Number(pan.value))/p.v.span*(p.w-56);
  const left=x(hit.start),right=x(hit.end);smart={id:e.pointerId,note:n,index:hit.index,indices:tuning.selectedIndices(),p,left,right,kind:gestureKind({x:p.x,left,right}),dx:0,dy:0,threshold:gestureThreshold(),pitchScale:(maxMidi-minMidi)/pitchHeight(),rect:canvas.getBoundingClientRect(),logicalHeight:canvasHeight(),source};canvas.dataset.smartGesture='captured';canvas.setPointerCapture(e.pointerId);e.preventDefault();});
 canvas.addEventListener('pointermove',e=>{if(!viewMap())return;if(scrub?.id===e.pointerId){setCursor(pointer(e).sec);return;}if(marquee?.id===e.pointerId){marquee.to=pointer(e);paint();return;}if(desktopMode()&&target==='input'){if(planGesture?.id!==e.pointerId)return;const g=planGesture,p=pointer(e),dx=p.x-g.p.x,dy=p.y-g.p.y;if(g.kind==='create'){g.to=p;g.draft=creationDraft(g,p,e.altKey);paint();return;}if(g.kind==='curve'){const sample=planPitchSample(g.n,p);g.samples.set(sample.at,sample);paint();return;}g.kind||=gestureKind({x:g.p.x,left:g.left,right:g.right,dx,dy});if(!g.kind)return;const dt=Math.round((planMap.time.secondsToTick(p.sec)-planMap.time.secondsToTick(g.p.sec))/(e.altKey?1:120))*(e.altKey?1:120);g.delta={tone:g.kind==='pitch'?Math.round(p.m-g.p.m):0,position:g.kind==='move'||g.kind==='left'?dt:0,duration:g.kind==='left'?-dt:g.kind==='right'?dt:0};paint();return;}if(tuning.mode()!=='smart'){canvas.style.cursor='';return;}const p=pointer(e);if(!smart){const hit=hitAt(p.sec);const x=s=>48+(s-Number(pan.value))/p.v.span*(p.w-56);canvas.style.cursor=hit?(gestureKind({x:p.x,left:x(hit.start),right:x(hit.end)})?'ew-resize':'move'):'';return;}if(e.pointerId!==smart.id)return;smart.dx=(e.clientX-smart.rect.left)*smart.p.w/smart.rect.width-smart.p.x;smart.dy=(e.clientY-smart.rect.top)*smart.logicalHeight/smart.rect.height-smart.p.y;smart.kind||=gestureKind({x:smart.p.x,left:smart.left,right:smart.right,dx:smart.dx,dy:smart.dy,threshold:smart.threshold});canvas.dataset.smartGesture=smart.kind||'captured';if(smart.kind==='pitch'){const delta=smartPitchDelta(smart,e.altKey);if(delta!==smart.liveDelta||(!smart.previewed&&tuning.livePlaying())){smart.liveDelta=delta;smart.previewed=tuning.previewShift(delta);}}paint();});
 canvas.addEventListener('pointerup',e=>{if(scrub?.id===e.pointerId){const g=scrub;scrub=null;setCursor(pointer(e).sec);if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(g.source===source){if(g.live)tuning.seekLive(cursor);else if(g.resume)startPlayback(variant);}return;}if(marquee?.id===e.pointerId){const g=marquee;marquee=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(g.source===source&&g.planKey===planKey&&!locked()){const p=pointer(e),ids=marqueeIndices(displayedNotes(),g.from,p);applySelection([...new Set([...g.prior,...ids])]);}paint();return;}if(planGesture?.id===e.pointerId){const g=planGesture;planGesture=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(g.kind==='create'){if(planEditable()&&g.key===planKey&&samePlanContext(g.context)){const draft=creationDraft(g,pointer(e),e.altKey);if(draft){try{const i=createPlanNote(draft);refreshPlan();applySelection([i],i);planMode='smart';refreshPlan();onPlanMessage('가창용 음표 생성 완료 · 기본 가사 아 · 원본 악보 유지');canvas.dataset.planCreation='committed';}catch(err){canvas.dataset.planCreation='blocked';onPlanMessage(err.message);}}}paint();return;}if(g.kind==='curve'){if(planEditable()&&canPitchPlan()&&g.key===planKey&&samePlanContext(g.context)){try{const sample=planPitchSample(g.n,pointer(e));g.samples.set(sample.at,sample);if(g.samples.size>1)editPlanPitch(g.n.index,drawPitchStroke([...g.samples.values()]));}catch(err){onPlanMessage(err.message);}refreshPlan();}paint();return;}const now=planContext();if(g.delta&&planEditable()&&g.key===planKey&&g.context.length===now.length&&g.context.every((v,i)=>v===now[i])&&Object.values(g.delta).some(Boolean)){try{editPlan(g.indices,g.delta);onPlanMessage('입력 음표 편집 완료 · 원본 악보 유지');}catch(err){onPlanMessage(err.message);}refreshPlan();}paint();return;}if(!smart||smart.id!==e.pointerId)return;const g=smart;smart=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(g.source!==source||locked()){if(g.previewed)tuning.cancelShift();canvas.dataset.smartGesture='cancelled';paint();return;}if(desktopMode()&&Math.max(Math.abs(g.dx),Math.abs(g.dy))<g.threshold){if(g.previewed)tuning.cancelShift();canvas.dataset.smartGesture='audition';if(!tuning.livePlaying())auditionSelected();paint();return;}if(g.kind==='pitch'){activeDomain='pitch';const delta=smartPitchDelta(g,e.altKey);canvas.dataset.smartGesture='pitch-commit';canvas.dataset.smartDelta=String(delta);tuning.shift(delta,g.liveDelta===delta?g.previewed:null);}else if(g.kind){canvas.dataset.smartGesture='timing-commit';activeDomain='timing';const rate=timing.rate(),delta=g.dx*g.p.v.span/(g.p.w-56)*rate,step=e.altKey?1:rate/100,frames=Math.round(Math.round(delta/step)*step);if(desktopMode()&&g.indices.length>1){const ok=timing.editGroup(g.indices,g.kind,frames);canvas.dataset.smartGesture=ok?'group-timing-commit':'group-timing-blocked';if(!ok)onPlanMessage('다중 시간 편집이 적용되지 않았습니다. 겹침, 병합·분할, 길이 및 범위를 확인하세요.');}else timing.editRegion(g.index,g.kind,frames);}paint();});
 function creationDraft(g,p,fine){if(Math.abs(p.x-g.p.x)<3)return null;const t=planMap.time,step=fine?1:120,snap=s=>clamp(Math.round(t.secondsToTick(clamp(s,0,planMap.duration))/step)*step,0,planMap.plan.duration),left=Math.min(snap(g.p.sec),snap(p.sec)),right=Math.max(snap(g.p.sec),snap(p.sec));return right>left?{position:left,duration:right-left,tone:clamp(Math.round(g.p.m),0,127),lyric:'아'}:null;}
 function planPitchSample(n,p){const ticks=planMap.time.secondsToTick(p.sec);return pitchPoint((ticks-n.tick)/n.ticks*100,(p.m-n.tone)*100);}
 canvas.addEventListener('dblclick',e=>{if(!planEditable()||planMode!=='smart')return;const p=pointer(e),n=planMap.notes.find(n=>p.sec>=n.scoreStart&&p.sec<=n.scoreEnd&&Math.abs(p.m-n.tone)<=.5);if(!n||n.lyric==='+')return;lyricEdit={index:n.index,key:planKey,context:planContext()};lyricField.value=n.lyric;lyricForm.hidden=false;lyricField.focus();lyricField.select();e.preventDefault();});
 function cancelScrub(){if(!scrub)return;const g=scrub;scrub=null;if(canvas.hasPointerCapture(g.id))canvas.releasePointerCapture(g.id);if(viewMap()&&g.source===source){setCursor(g.before);if(g.resume)startPlayback(variant);}}
 for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{cancelScrub();if(marquee){marquee=null;paint();}if(planGesture){planGesture=null;paint();}if(smart)cancelSmart();});
 box.addEventListener('keydown',e=>{if(e.key==='Escape'&&marquee){const id=marquee.id;marquee=null;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);paint();e.preventDefault();e.stopPropagation();return;}if(e.key==='Escape'&&planGesture){const id=planGesture.id;planGesture=null;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);paint();e.preventDefault();e.stopPropagation();return;}if(e.key==='Escape'&&(scrub||smart)){cancelScrub();if(smart)cancelSmart();e.preventDefault();e.stopPropagation();return;}if(!mapping||locked()||['INPUT','SELECT','TEXTAREA','BUTTON'].includes(e.target.tagName)||e.target.isContentEditable)return;
  if(['1','2','3','4','5'].includes(e.key)){tuning.setMode({'1':'smart','2':'center','3':'pen','4':'drift','5':'modulation'}[e.key]);e.preventDefault();}
  // Space and Home are owned by the workspace dialog, not this inner canvas.
  else if(!desktopMode()&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){editHistory(e.shiftKey?'redo':'undo',activeDomain);e.preventDefault();e.stopPropagation();}
 });
 const workspaceDialog=host.closest('dialog')||box;
 workspaceDialog.addEventListener('keydown',e=>{
  if(desktopMode()&&(e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='z'&&!e.target.closest?.('input,select,textarea,[contenteditable=true]')){
   // Keep Ctrl/Cmd+Z in the visible vocal editor, including toolbar focus.
   e.stopPropagation();e.preventDefault();
   if(!viewMap()||locked()||smart||planGesture||scrub||marquee)return;
   const dir=e.shiftKey?'redo':'undo';
   if(target==='actual')editHistory(dir,activeDomain);
   else if(planEditable())try{historyPlan(dir);refreshPlan();paint();}catch(err){onPlanMessage(err.message);}
   return;
  }
  if(!viewMap()||locked()||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.target.closest?.('input,select,textarea,[contenteditable=true]')||e.target.isContentEditable)return;
  if(e.code==='Space'){if(e.target.closest?.('button:not([data-desktop-action=actual]),[role=button]'))return;e.preventDefault();if(!e.repeat)play(variant);}else if(e.key==='Home'){e.preventDefault();seekTo(0);}
 });
 const ro=new ResizeObserver(()=>paint());ro.observe(canvas);ro.observe(overview);
 // Capture before invalidation erases the independent audio editing state.
 function audioSnapshot(includeOrder=true){if(!source||!analysis)return null;const saved=timing.snapshot();if(desktopMode()&&saved)saved.loop={...saved.loop,loop:loopEnabled};return {analysis,pitch:tuning.snapshot(),timing:saved,...(includeOrder&&desktopMode()&&editOrder.known?{orderedHistory:editOrder.snapshot()}: {})};}
 function retirementSnapshot(){const edited=!!tuning?.hasEdits()||!!timing?.hasEdits();return {edited,snapshot:edited?audioSnapshot(false):null,latest:source?timing?.latest()||(!edited?source:null):null};}
 function snapshotView(){if(!desktopMode()||!viewMap())return null;return {span:range().span,start:Number(pan.value),minMidi,maxMidi,cursor,selected,target,selection:[...selectedIndices()].sort((a,b)=>a-b),follow:follow.checked,waveCollapsed};}
 function restoreView(v){if(!desktopMode()||!viewMap())return;const m=viewMap();if(v){const span=clamp(v.span,Math.min(.05,m.duration),m.duration);chooseSpan(span);minMidi=v.minMidi;maxMidi=v.maxMidi;updatePan();pan.value=String(clamp(v.start,0,Number(pan.max)));selected=clamp(v.selected,0,Math.max(0,m.notes.length-1));const ids=(v.selection??[selected]).filter(i=>Number.isSafeInteger(i)&&m.notes[i]);planSelection=new Set(ids);if(mapping)tuning?.selectMany(ids,selected,false);note.value=ids.length?String(selected):'';follow.checked=v.follow??false;setWaveCollapsed(v.waveCollapsed??false);setCursor(v.cursor);shareView();}else{chooseSpan('0');pan.value='0';minMidi=baseMinMidi;maxMidi=baseMaxMidi;selected=0;planSelection=new Set([0]);setWaveCollapsed(false);setCursor(0);shareView();}}
 function latest(){return source?timing?.latest()||(!tuning?.hasEdits()&&!timing?.hasEdits()?source:null):getResult();}
 function canPrepareLatest(){return !!source&&(!!timing?.canPrepareOutput()||!timing?.hasChanged()&&!!tuning?.canPrepareOutput());}
 function outputRevision(){return `${tuning?.viewRevision()??0}:${timing?.viewRevision()??0}`;}
 async function prepareLatest(){
  const current=latest();if(current)return current;
  if(!canPrepareLatest())return null;
  const captured=source,rev=outputRevision(),out=timing?.hasChanged()?await timing.prepareOutput():await tuning.prepareOutput();
  if(!out||captured!==source||rev!==outputRevision())return null;timing.sync();return latest();
 }
 reset();sync();return {sync,setTarget,snapshotView,restoreView,pauseTuning:()=>tuning?.pause(),hasAudioEdits:()=>!!tuning?.hasEdits()||!!timing?.hasEdits(),clear:reset,latest,canPreparedListen,previewPrepared,canPrepareLatest,prepareLatest,outputRevision,snapshot:audioSnapshot,retirementSnapshot,restore(captured,x){reset();if(!x?.analysis)return;source=captured;show(x.analysis,captured.plan);tuning.restore(x.pitch);timing.restore(x.timing);if(desktopMode()&&x.orderedHistory)editOrder.restore(x.orderedHistory,{pitch:x.pitch.history,timing:x.timing.history});if(desktopMode()){loopEnabled=x.timing.loop.loop;loopButton.setAttribute('aria-pressed',String(loopEnabled));}box.dataset.analysisState='ready';status.textContent='저장된 실제 음원 및 편집 이력 복원';sync();paint();},close:()=>{smart=null;scrub=null;planGesture=null;marquee=null;overviewDrag=null;tuning?.pause();timing?.pause();},pauseTiming:()=>timing?.pause()};
}
