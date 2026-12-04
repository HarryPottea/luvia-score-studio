// Score-linked presentation only. All audio and edits still use the existing
// validated rendering plan, note editor, and engine authorization.
const el=(tag,cls='',t='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(t)n.textContent=t;return n;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const noteName=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1);
export function mountVocalWorkspace({dialog,libraryHost,project,getPlan,canEdit,selectNote,onMessage,locked}){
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
 toolbar.append(label,toolset);let zoom=1,scale=.11,plan=null,key='',chosen=null,open=false,min=48,max=72,paintId=0,lockedState=null;
 const hint=el('p','vw-roll-hint','악보의 가창 음표를 선택해 발음과 표현을 편집합니다. 원본 악보의 음정·길이는 변경하지 않습니다.');
 const view=el('div','vw-roll-view'),content=el('div','vw-roll-content'),ruler=el('div','vw-roll-ruler'),keys=el('div','vw-roll-keys'),grid=el('div','vw-roll-grid');view.tabIndex=0;view.setAttribute('aria-label','피아노롤 스크롤 영역');view.append(content);content.append(grid,ruler,keys);roller.append(toolbar,hint,view);
 const rowH=23,rulerH=31,keyW=62,ztext=el('output','vw-zoom-label','100%');
 function btn(t,key,action){const b=el('button','',t);b.type='button';b.dataset.rollAction=key;b.onclick=action;toolset.append(b);return b;}
 function setZoom(next){if(!plan)return;const tick=Math.max(0,view.scrollLeft/scale);zoom=clamp(next,.25,8);scale=.11*zoom;size();view.scrollLeft=tick*scale;paint();ztext.value=Math.round(zoom*100)+'%';}
 btn('−','out',()=>setZoom(zoom/1.35));toolset.append(ztext);btn('＋','in',()=>setZoom(zoom*1.35));btn('맞춤','fit',()=>setZoom((view.clientWidth-keyW-20)/(plan?.duration*.11||1)));
 const prev=btn('이전 음표','prev',()=>focusNote(Math.max(0,(chosen??1)-1))),next=btn('다음 음표','next',()=>focusNote(Math.min((plan?.notes.length??1)-1,(chosen??-1)+1)));
 function size(){if(!plan)return;const w=Math.max(view.clientWidth||600,Math.ceil(plan.duration*scale)+keyW+24),h=rulerH+(max-min+1)*rowH;content.style.width=w+'px';content.style.height=h+'px';grid.style.width=(w-keyW)+'px';grid.style.height=(h-rulerH)+'px';ruler.style.width=(w-keyW)+'px';keys.style.height=(h-rulerH)+'px';}
 function focusNote(i){if(!plan||!plan.notes[i])return;const n=plan.notes[i];view.scrollLeft=Math.max(0,n.position*scale-view.clientWidth*.25);view.scrollTop=Math.max(0,(max-n.tone)*rowH-view.clientHeight*.35);paint();activate(i);}
 function activate(i){if(!canEdit()){onMessage('보컬을 연결하고 선택한 후 편집하세요. 작업 중에는 편집할 수 없습니다.');return;}if(selectNote(i)){chosen=i;paint();q('.vocal-note-editor')?.scrollIntoView({block:'nearest'});}}
 function paint(){if(!plan||!open)return;const offset=view.scrollLeft,lo=Math.max(0,(offset-keyW-150)/scale),hi=(offset+view.clientWidth+150)/scale;const focused=document.activeElement?.dataset?.rollNote;
  grid.replaceChildren();ruler.replaceChildren();keys.replaceChildren();
  for(let n=max;n>=min;n--){const row=el('div','vw-pitch-row');row.style.top=((max-n)*rowH)+'px';if([1,3,6,8,10].includes(n%12))row.classList.add('is-sharp');grid.append(row);const k=el('div','vw-key',noteName(n));k.style.top=((max-n)*rowH)+'px';if(row.classList.contains('is-sharp'))k.classList.add('is-sharp');keys.append(k);}
  for(const [i,m] of plan.measures.entries()){if(m.end<lo||m.start>hi)continue;const x=el('span','vw-bar',String(plan.startMeasure+i));x.style.left=(m.start*scale)+'px';x.style.width=Math.max(1,(m.end-m.start)*scale)+'px';ruler.append(x);const line=el('div','vw-bar-line');line.style.left=(m.start*scale)+'px';grid.append(line);for(let p=m.start+480;p<m.end;p+=480){if(p<lo||p>hi)continue;const beat=el('div','vw-beat-line');beat.style.left=(p*scale)+'px';grid.append(beat);}}
  for(const [i,n] of plan.notes.entries()){if(n.position+n.duration<lo||n.position>hi)continue;const b=el('button','vw-note',n.edit?.lyric??n.lyric);b.type='button';b.dataset.rollNote=String(i);b.style.left=(n.position*scale)+'px';b.style.top=((max-n.tone)*rowH+2)+'px';b.style.width=Math.max(9,n.duration*scale-2)+'px';b.setAttribute('aria-label',(i+1)+'번째 음표 '+(n.edit?.lyric??n.lyric)+' '+noteName(n.tone));b.setAttribute('aria-pressed',String(i===chosen));b.disabled=locked();if(n.edit)b.classList.add('is-edited');b.onclick=()=>activate(i);grid.append(b);
   if(n.edit?.pitch){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 100 24');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.classList.add('vw-note-curve');const poly=document.createElementNS(ns,'polyline');poly.setAttribute('points',n.edit.pitch.map(p=>p.at+','+(12-p.cents/20)).join(' '));poly.setAttribute('fill','none');poly.setAttribute('stroke','currentColor');poly.setAttribute('vector-effect','non-scaling-stroke');svg.append(poly);svg.style.left=b.style.left;svg.style.top=b.style.top;svg.style.width=b.style.width;grid.append(svg);}
  }
  if(focused!==undefined)grid.querySelector('[data-roll-note="'+focused+'"]')?.focus({preventScroll:true});
  prev.disabled=locked()||!canEdit()||chosen===0;next.disabled=locked()||!canEdit()||chosen===plan.notes.length-1;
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
 function sync(){if(!open)return;try{const p=getPlan(),k=JSON.stringify(p),l=locked()+'|'+canEdit();if(k!==key){const old=plan;plan=p;key=k;if(!old||old.duration!==p.duration||old.startMeasure!==p.startMeasure){chosen=null;view.scrollLeft=0;view.scrollTop=0;}min=127;max=0;for(const n of p.notes){min=Math.min(min,n.tone);max=Math.max(max,n.tone);}min=Math.max(0,min-4);max=Math.min(127,max+4);if(max-min<15){min=Math.max(0,min-4);max=Math.min(127,max+4);}hint.textContent=p.startMeasure+'–'+(p.startMeasure+p.measures.length-1)+'마디 · '+p.notes.length+'개 음표 · 표시 곡선은 편집 입력값이며 실제 합성 피치가 아닙니다.';size();paint();}else if(l!==lockedState)paint();lockedState=l;}catch(e){plan=null;key='';chosen=null;grid.replaceChildren();ruler.replaceChildren();keys.replaceChildren();content.style.width='100%';content.style.height='100%';hint.textContent=e.message;prev.disabled=next.disabled=true;}}
 return {open:()=>{open=true;sync();if(plan){size();paint();}},close:()=>{open=false;cancelAnimationFrame(paintId);},sync,select:i=>{chosen=i;paint();}};
}
