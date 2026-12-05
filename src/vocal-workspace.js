import {neutralPitch,movePitchPoint,insertPitchPoint,removePitchPoint,drawPitchStroke,pitchPoint,pitchCoordinates} from './vocal-pitch-roll.js';
// Score-linked presentation only. All audio and edits still use the existing
// validated rendering plan, note editor, and engine authorization.
const el=(tag,cls='',t='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(t)n.textContent=t;return n;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const noteName=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1);
export function mountVocalWorkspace({dialog,libraryHost,project,getPlan,canEdit,selectNote,canPitch,editContext,applyPitch,applyGeometry,stepHistory,onMessage,locked}){
 const q=s=>dialog.querySelector(s),part=(name,title)=>{const x=el('section','vw-section');x.dataset.workspaceSection=name;x.setAttribute('aria-label',title);x.append(el('h3','vw-section-title',title));return x;};
 const header=el('header','vw-header'),head=q('.vocal-head'),title=q('#vocal-title'),brand=el('div','vw-brand');brand.append(head.querySelector('span'),title);header.append(brand);
 const nav=el('nav','vw-nav');nav.setAttribute('aria-label','보컬 작업 공간');header.append(nav);
 const modes=el('div','vw-modes');for(const [key,label] of [['basic','기본'],['advanced','전문가']]){const b=el('button','',label);b.type='button';b.dataset.workspaceMode=key;b.setAttribute('aria-pressed',String(key==='basic'));b.onclick=()=>setMode(key);modes.append(b);}header.append(modes,q('[data-close]'));head.remove();
 const body=el('div','vw-body'),left=el('aside','vw-left'),center=el('main','vw-center'),right=el('aside','vw-right');
 const score=part('score','01 / 악보 구간'),engine=part('engine','02 / 로컬 엔진'),lib=part('library','03 / 보컬 라이브러리'),edit=part('editor','04 / 가창 편집'),voice=part('voice','보컬 및 스타일'),mix=part('mix','05 / 반주 및 멀티 보컬'),exports=part('export','06 / 음원 및 파일'),projects=part('project','작업 보관');
 const move=(to,...nodes)=>{for(const n of nodes)if(n)to.append(n);};
 move(score,q('[data-lane]').closest('.vocal-fields'),q('[data-full-range]').closest('.vocal-actions'),q('[data-range-info]'),q('[data-selection]'));
 move(engine,q('[data-engine]'),q('[data-install]'),q('[data-pair]'),q('[data-disconnect]'),q('[data-token]').closest('details'));
 move(lib,libraryHost);
 move(voice,q('[data-gender]').closest('.vocal-fields'),q('[data-voice-hint]'),q('[data-expression]'),q('[data-credit]'));
 const roller=el('div','vw-roll'),toolbar=el('div','vw-roll-tools'),label=el('strong','','PIANO ROLL / 가창 음표'),toolset=el('div','vw-roll-zoom');
 toolbar.append(label,toolset);let zoom=1,scale=.11,plan=null,key='',chosen=null,open=false,min=48,max=72,paintId=0,lockedState=null,selection=new Set(),gesture=null,snap=120,mode='note',activePoint=null;
 const hint=el('p','vw-roll-hint','악보의 가창 음표를 선택해 발음과 표현을 편집합니다. 원본 악보의 음정·길이는 변경하지 않습니다.');
 const view=el('div','vw-roll-view'),content=el('div','vw-roll-content'),ruler=el('div','vw-roll-ruler'),keys=el('div','vw-roll-keys'),grid=el('div','vw-roll-grid');view.tabIndex=0;view.setAttribute('aria-label','피아노롤 스크롤 영역');view.append(content);content.append(grid,ruler,keys);roller.append(toolbar,hint,view);
 const rowH=23,rulerH=31,keyW=62,ztext=el('output','vw-zoom-label','100%');
 function btn(t,key,action){const b=el('button','',t);b.type='button';b.dataset.rollAction=key;b.onclick=action;toolset.append(b);return b;}
 function setZoom(next){if(!plan)return;const tick=Math.max(0,view.scrollLeft/scale);zoom=clamp(next,.25,8);scale=.11*zoom;size();view.scrollLeft=tick*scale;paint();ztext.value=Math.round(zoom*100)+'%';}
 btn('−','out',()=>setZoom(zoom/1.35));toolset.append(ztext);btn('＋','in',()=>setZoom(zoom*1.35));btn('맞춤','fit',()=>setZoom((view.clientWidth-keyW-20)/(plan?.duration*.11||1)));
 const snapSelect=el('select','vw-snap');snapSelect.setAttribute('aria-label','가창 편집 스냅');for(const [v,t] of [[1,'스냅 없음'],[30,'1/64'],[60,'1/32'],[120,'1/16'],[240,'1/8'],[480,'1/4']])snapSelect.add(new Option(t,String(v)));snapSelect.value='120';snapSelect.onchange=()=>{snap=Number(snapSelect.value);};toolset.append(snapSelect);const undo=btn('↶','undo',()=>history('undo')),redo=btn('↷','redo',()=>history('redo'));
 const modeButtons=[];for(const [k,t] of [['note','음표'],['point','피치 점'],['draw','피치 펜']]){const b=btn(t,'mode-'+k,()=>setEditMode(k));b.setAttribute('aria-pressed',String(mode===k));modeButtons.push([k,b]);}const resetPitch=btn('피치 초기화','pitch-reset',()=>{if(chosen!==null&&pitchAllowed())commitPitch(chosen,null);});const delPoint=btn('점 삭제','pitch-delete',()=>deleteActive());
 const prev=btn('이전 음표','prev',()=>focusNote(Math.max(0,(chosen??1)-1))),next=btn('다음 음표','next',()=>focusNote(Math.min((plan?.notes.length??1)-1,(chosen??-1)+1)));
 function size(){if(!plan)return;const w=Math.max(view.clientWidth||600,Math.ceil(plan.duration*scale)+keyW+24),h=rulerH+(max-min+1)*rowH;content.style.width=w+'px';content.style.height=h+'px';grid.style.width=(w-keyW)+'px';grid.style.height=(h-rulerH)+'px';ruler.style.width=(w-keyW)+'px';keys.style.height=(h-rulerH)+'px';}
 function focusNote(i){if(!plan||!plan.notes[i])return;const n=plan.notes[i];view.scrollLeft=Math.max(0,n.position*scale-view.clientWidth*.25);view.scrollTop=Math.max(0,(max-n.tone)*rowH-view.clientHeight*.35);paint();activate(i);}
 function pitchAllowed(){return canEdit()&&!!canPitch()&&!locked();}
 function sameContext(a,b){return a.length===b.length&&a.every((x,i)=>x===b[i]);}
 function setEditMode(next){if(next!=='note'&&!pitchAllowed())return;cancelGesture();mode=next;activePoint=null;roller.dataset.editMode=mode;for(const [k,b] of modeButtons)b.setAttribute('aria-pressed',String(k===mode));paint();}
 roller.dataset.editMode=mode;
 function activate(i){if(!canEdit()){onMessage('보컬을 연결하고 선택한 후 편집하세요. 작업 중에는 편집할 수 없습니다.');return;}selection=new Set([i]);if(selectNote(i)){chosen=i;paint();}}
 function history(direction){if(!canEdit())return;try{if(stepHistory(direction))onMessage('편집 '+(direction==='undo'?'실행 취소':'다시 실행')+' · 다시 생성하세요.');}catch(e){onMessage(e.message);}sync();}
 function commit(indices,delta){if(!canEdit())return;try{applyGeometry(indices,delta);onMessage('가창 음표 편집 완료 · 다시 생성하세요.');}catch(e){onMessage(e.message);}sync();paint();}
 function curveFor(i){return plan.notes[i].edit?.pitch??neutralPitch();}
 function commitPitch(i,points){if(!pitchAllowed())return;try{activate(i);applyPitch(i,points);onMessage('피치 편집 완료 · 다시 생성하세요.');}catch(e){onMessage(e.message);}sync();paint();}
 function deleteActive(){if(!pitchAllowed()||!activePoint||!plan?.notes[activePoint.note])return;try{const i=activePoint.note,next=removePitchPoint(curveFor(i),activePoint.point);activePoint=null;commitPitch(i,next);}catch(e){onMessage(e.message);}}
 function pointerPitch(i,e){const n=plan.notes[i],r=grid.getBoundingClientRect(),x=e.clientX-r.left-n.position*scale,y=e.clientY-r.top;return pitchPoint(x/(n.duration*scale)*100,((max-n.tone)*rowH+rowH/2-y)*100/rowH);}
 const ns='http://www.w3.org/2000/svg',svgEl=(tag)=>document.createElementNS(ns,tag);
 function renderCurve(svg,i,points){
  const n=plan.notes[i],w=n.duration*scale,mid=2*rowH+6;svg.replaceChildren();
  const xy=p=>{const c=pitchCoordinates(n,scale,rowH,max,p);return [c.x,mid-p.cents*rowH/100];};
  const coords=points.map(xy);let d='M'+coords[0].join(' ');
  for(let j=1;j<coords.length;j++){const [x0,y0]=coords[j-1],[x,y]=coords[j];d+=points[j-1].shape==='io'?' C'+(x0+(x-x0)/2)+' '+y0+' '+(x0+(x-x0)/2)+' '+y+' '+x+' '+y:' L'+x+' '+y;}
  const path=svgEl('path');path.setAttribute('d',d);path.setAttribute('class','vw-pitch-line');svg.append(path);
  if(mode==='draw'&&pitchAllowed()){const hit=svgEl('rect');hit.setAttribute('width',String(Math.max(1,w)));hit.setAttribute('height',String(4*rowH+12));hit.setAttribute('class','vw-pitch-draw-hit');svg.append(hit);}
  if(mode==='point'&&pitchAllowed()){
   const hit=svgEl('path');hit.setAttribute('d',d);hit.setAttribute('class','vw-pitch-point-hit');svg.append(hit);
   for(const [j,p] of points.entries()){const [x,y]=xy(p),h=svgEl('circle');h.setAttribute('cx',x);h.setAttribute('cy',y);h.setAttribute('r','4');h.dataset.rollPitchPoint=String(j);h.setAttribute('class','vw-pitch-handle'+(activePoint?.note===i&&activePoint.point===j?' active':''));svg.append(h);}
  }
 }
 function pitchTarget(e){const s=e.target.closest('[data-roll-pitch-note]'),b=e.target.closest('[data-roll-note]');const i=Number(s?.dataset.rollPitchNote??b?.dataset.rollNote??-1);return plan?.notes[i]?i:null;}
 function cancelGesture(){const g=gesture;gesture=null;if(g&&grid.hasPointerCapture(g.id))grid.releasePointerCapture(g.id);paint();}
 function dragDelta(g,e){const dt=Math.round((e.clientX-g.x)/scale/snap)*snap;const pitch=Math.round((g.y-e.clientY)/rowH);if(g.kind==='left')return {tone:0,position:dt,duration:-dt};if(g.kind==='right')return {tone:0,position:0,duration:dt};return {tone:pitch,position:dt,duration:0};}
 grid.addEventListener('pointerdown',e=>{
 if(mode!=='note'){
  if(e.button!==0||!pitchAllowed()||gesture)return;const i=pitchTarget(e);if(i===null)return;
  const h=e.target.closest('[data-roll-pitch-point]'),point=h?Number(h.dataset.rollPitchPoint):null;
  if(mode==='point'&&point===null){if(chosen!==i)activate(i);return;}
  const p=pointerPitch(i,e),base=curveFor(i).map(x=>({...x}));activePoint=mode==='point'?{note:i,point}:null;
  gesture={id:e.pointerId,kind:mode==='point'?'pitch-point':'pitch-draw',note:i,point,base,key,context:editContext(),samples:new Map([[p.at,p]]),preview:base,x:e.clientX,y:e.clientY,moved:false};grid.setPointerCapture(e.pointerId);view.focus({preventScroll:true});e.preventDefault();return;
 }
 const b=e.target.closest('[data-roll-note]');if(!b||e.button!==0||!canEdit()||gesture)return;const i=Number(b.dataset.rollNote),multi=e.ctrlKey||e.metaKey||e.shiftKey;if(multi){if(selection.has(i))selection.delete(i);else selection.add(i);chosen=selection.has(i)?i:selection.values().next().value??null;paint();e.preventDefault();return;}if(!selection.has(i))selection=new Set([i]);chosen=i;const r=b.getBoundingClientRect(),edge=Math.min(7,r.width/4),kind=e.clientX-r.left<edge?'left':r.right-e.clientX<edge?'right':'move';gesture={id:e.pointerId,x:e.clientX,y:e.clientY,kind,indices:[...selection],key,context:editContext(),moved:false};grid.setPointerCapture(e.pointerId);e.preventDefault();});
 grid.addEventListener('pointermove',e=>{const g=gesture;if(!g||g.id!==e.pointerId)return;if(Math.abs(e.clientX-g.x)+Math.abs(e.clientY-g.y)>3)g.moved=true;if(!g.moved)return;
 if(g.kind.startsWith('pitch-')){if(!pitchAllowed()||g.key!==key||!sameContext(g.context,editContext()))return;const p=pointerPitch(g.note,e);g.samples.set(p.at,p);g.preview=g.kind==='pitch-point'?movePitchPoint(g.base,g.point,p.at,p.cents):drawPitchStroke([...g.samples.values()]);const svg=grid.querySelector('[data-roll-pitch-note="'+g.note+'"]');if(svg)renderCurve(svg,g.note,g.preview);return;}
 const d=dragDelta(g,e);for(const i of g.indices){const b=grid.querySelector('[data-roll-note="'+i+'"]');if(!b)continue;const n=plan.notes[i];b.style.transform='translate('+d.position*scale+'px,'+(-d.tone*rowH)+'px)';b.style.width=Math.max(9,(n.duration+d.duration)*scale-2)+'px';}});
 function finish(e,cancel=false){const g=gesture;if(!g||g.id!==e.pointerId)return;gesture=null;if(grid.hasPointerCapture(e.pointerId))grid.releasePointerCapture(e.pointerId);if(!cancel&&g.key===key&&canEdit()&&sameContext(g.context,editContext())){
 if(g.kind.startsWith('pitch-')){if(pitchAllowed()){if(g.moved){const p=pointerPitch(g.note,e);g.samples.set(p.at,p);const points=g.kind==='pitch-point'?movePitchPoint(g.base,g.point,p.at,p.cents):drawPitchStroke([...g.samples.values()]);commitPitch(g.note,points);return;}activate(g.note);}paint();return;}
 if(g.moved){const d=dragDelta(g,e);if(Object.values(d).some(Boolean)){commit(g.indices,d);return;}}else if(chosen!==null){activate(chosen);return;}}paint();}
 grid.addEventListener('dblclick',e=>{if(mode!=='point'||!pitchAllowed()||e.target.closest('[data-roll-pitch-point]'))return;const i=pitchTarget(e);if(i===null)return;e.preventDefault();try{const p=pointerPitch(i,e),next=insertPitchPoint(curveFor(i),p.at,p.cents);activePoint={note:i,point:next.findIndex(x=>x.at===p.at)};commitPitch(i,next);}catch(err){onMessage(err.message);}});
 grid.addEventListener('contextmenu',e=>{if(mode!=='point'||!pitchAllowed())return;const h=e.target.closest('[data-roll-pitch-point]'),i=pitchTarget(e);if(!h||i===null)return;e.preventDefault();activePoint={note:i,point:Number(h.dataset.rollPitchPoint)};deleteActive();});
 grid.addEventListener('pointerup',e=>finish(e));grid.addEventListener('pointercancel',e=>finish(e,true));grid.addEventListener('lostpointercapture',e=>{if(gesture?.id===e.pointerId)finish(e,true);});
 view.addEventListener('keydown',e=>{if(!canEdit()||!plan||e.target.matches('input,select,textarea'))return;const mod=e.ctrlKey||e.metaKey;if(mod&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();history(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo');return;}if(mod&&e.key.toLowerCase()==='a'){e.preventDefault();selection=new Set(plan.notes.map((_,i)=>i));paint();return;}if(e.key==='Escape'){cancelGesture();activePoint=null;selection.clear();chosen=null;paint();return;}if(mode!=='note'){if(['Delete','Backspace'].includes(e.key)){e.preventDefault();deleteActive();}return;}if(!selection.size||e.altKey)return;const d={tone:0,position:0,duration:0};if(e.key==='ArrowUp'||e.key==='ArrowDown')d.tone=(e.key==='ArrowUp'?1:-1)*(e.shiftKey?12:1);else if(e.key==='ArrowLeft'||e.key==='ArrowRight')d[e.shiftKey?'duration':'position']=(e.key==='ArrowRight'?1:-1)*snap;else return;e.preventDefault();commit([...selection],d);});
 function paint(){if(!plan||!open||gesture)return;const offset=view.scrollLeft,lo=Math.max(0,(offset-keyW-150)/scale),hi=(offset+view.clientWidth+150)/scale;const focused=document.activeElement?.dataset?.rollNote;
  grid.replaceChildren();ruler.replaceChildren();keys.replaceChildren();
  for(let n=max;n>=min;n--){const row=el('div','vw-pitch-row');row.style.top=((max-n)*rowH)+'px';if([1,3,6,8,10].includes(n%12))row.classList.add('is-sharp');grid.append(row);const k=el('div','vw-key',noteName(n));k.style.top=((max-n)*rowH)+'px';if(row.classList.contains('is-sharp'))k.classList.add('is-sharp');keys.append(k);}
  for(const [i,m] of plan.measures.entries()){if(m.end<lo||m.start>hi)continue;const x=el('span','vw-bar',String(plan.startMeasure+i));x.style.left=(m.start*scale)+'px';x.style.width=Math.max(1,(m.end-m.start)*scale)+'px';ruler.append(x);const line=el('div','vw-bar-line');line.style.left=(m.start*scale)+'px';grid.append(line);for(let p=m.start+480;p<m.end;p+=480){if(p<lo||p>hi)continue;const beat=el('div','vw-beat-line');beat.style.left=(p*scale)+'px';grid.append(beat);}}
  for(const [i,n] of plan.notes.entries()){if(n.position+n.duration<lo||n.position>hi)continue;const b=el('button','vw-note',n.edit?.lyric??n.lyric);b.type='button';b.dataset.rollNote=String(i);b.style.left=(n.position*scale)+'px';b.style.top=((max-n.tone)*rowH+2)+'px';b.style.width=Math.max(9,n.duration*scale-2)+'px';b.setAttribute('aria-label',(i+1)+'번째 음표 '+(n.edit?.lyric??n.lyric)+' '+noteName(n.tone));b.setAttribute('aria-pressed',String(selection.has(i)||i===chosen));b.disabled=locked();if(n.edit)b.classList.add('is-edited');b.onclick=e=>{if(e.detail===0)activate(i);};grid.append(b);
   if(n.edit?.pitch||mode!=='note'){const svg=svgEl('svg');svg.classList.add('vw-note-curve');svg.dataset.rollPitchNote=String(i);svg.setAttribute('width',String(Math.max(1,n.duration*scale)));svg.setAttribute('height',String(4*rowH+12));svg.setAttribute('aria-label','편집 피치 곡선 · 실제 합성 피치 아님');svg.style.left=(n.position*scale)+'px';svg.style.top=((max-n.tone)*rowH+rowH/2-2*rowH-6)+'px';svg.style.width=Math.max(1,n.duration*scale)+'px';svg.style.height=(4*rowH+12)+'px';renderCurve(svg,i,curveFor(i));grid.append(svg);}
  }
  if(focused!==undefined)grid.querySelector('[data-roll-note="'+focused+'"]')?.focus({preventScroll:true});
  undo.disabled=redo.disabled=snapSelect.disabled=locked()||!canEdit();for(const [k,b] of modeButtons)b.disabled=k!=='note'&&!pitchAllowed();resetPitch.disabled=!pitchAllowed()||chosen===null||!plan.notes[chosen]?.edit?.pitch;delPoint.disabled=!pitchAllowed()||!activePoint||activePoint.point<=0||activePoint.point>=(plan.notes[activePoint.note]?.edit?.pitch?.length??2)-1;prev.disabled=locked()||!canEdit()||chosen===0;next.disabled=locked()||!canEdit()||chosen===plan.notes.length-1;
 }
 view.addEventListener('scroll',()=>{cancelAnimationFrame(paintId);paintId=requestAnimationFrame(paint);});
 view.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key)||!e.altKey||!plan)return;e.preventDefault();focusNote(clamp((chosen??0)+(e.key==='ArrowRight'?1:-1),0,plan.notes.length-1));});
 const resize=new ResizeObserver(()=>{if(open&&plan){size();paint();}});resize.observe(view);
 move(edit,roller,q('.vocal-note-editor'));move(mix,q('.vocal-backing'),q('.vocal-ensemble'));
 move(exports,q('[data-vocal-audio]'),q('[data-position]'),q('[data-preview-actions]'),q('[data-download]'),q('[data-midi]'),q('[data-logic]'),q('[data-logic-info]'),q('[data-save-settings]'));
 move(projects,project);move(left,score,engine,lib);move(center,edit,mix);move(right,voice,exports,projects);body.append(left,center,right);
 const footer=el('footer','vw-footer');move(footer,q('[data-status]'),q('[data-render]').closest('.vocal-actions'));
 dialog.replaceChildren(header,body,footer);
 for(const [section,t] of [[score,'악보'],[lib,'보컬'],[edit,'편집'],[mix,'믹스'],[exports,'저장'],[projects,'프로젝트']]){const b=el('button','',t);b.type='button';b.dataset.workspaceNav=section.dataset.workspaceSection;b.onclick=()=>{section.scrollIntoView({block:'start',behavior:'auto'});section.querySelector('h3')?.focus({preventScroll:true});};section.querySelector('h3').tabIndex=-1;nav.append(b);}
 function setMode(mode){dialog.dataset.workspaceMode=mode;for(const b of modes.children)b.setAttribute('aria-pressed',String(b.dataset.workspaceMode===mode));}
 setMode('basic');
 function sync(){if(!open)return;try{const p=getPlan(),k=JSON.stringify(p),l=locked()+'|'+canEdit()+'|'+canPitch();if(gesture&&(k!==key||!sameContext(gesture.context,editContext())||locked()||!canEdit()))cancelGesture();if(mode!=='note'&&!pitchAllowed()){mode='note';activePoint=null;roller.dataset.editMode=mode;for(const [m,b] of modeButtons)b.setAttribute('aria-pressed',String(m===mode));}if(k!==key){const old=plan;plan=p;key=k;if(!old||old.duration!==p.duration||old.startMeasure!==p.startMeasure){chosen=null;activePoint=null;selection.clear();view.scrollLeft=0;view.scrollTop=0;}min=127;max=0;for(const n of p.notes){min=Math.min(min,n.tone);max=Math.max(max,n.tone);}min=Math.max(0,min-4);max=Math.min(127,max+4);if(max-min<15){min=Math.max(0,min-4);max=Math.min(127,max+4);}hint.textContent=p.startMeasure+'–'+(p.startMeasure+p.measures.length-1)+'마디 · '+p.notes.length+'개 음표 · 상하: 음정 / 좌우: 위치 / 양끝: 길이 / Ctrl 또는 Shift: 다중 선택 · 피치 점: 드래그/더블클릭/삭제 · 피치 펜: 음표별 곡선 그리기 · 입력값이며 실제 합성 피치 아님';size();paint();}else if(l!==lockedState)paint();lockedState=l;}catch(e){plan=null;key='';chosen=null;grid.replaceChildren();ruler.replaceChildren();keys.replaceChildren();content.style.width='100%';content.style.height='100%';hint.textContent=e.message;prev.disabled=next.disabled=true;}}
 return {open:()=>{open=true;sync();if(plan){size();paint();}},close:()=>{open=false;cancelGesture();cancelAnimationFrame(paintId);},sync,select:i=>{if(i!==chosen){chosen=i;activePoint=null;selection=i===null?new Set():new Set([i]);}paint();}};
}
