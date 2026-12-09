// Session-only note editor; score and render-note identities are deliberately separate.
import {applyNoteEdits,validateNoteEdit,secondsAt,geometryNote,augmentVocalPlan} from './vocal-core.js';
import {directingPreset,vibratoPreview,DirectingHistory} from './vocal-directing.js';
import {suggestKoreanPronunciation} from './vocal-korean-pronunciation.js';
const defaults={length:0,period:175,depth:25,in:10,out:10};
const sig=(plan,model)=>JSON.stringify({plan,model:model.id,phonemizer:model.phonemizer??'korean-legacy',caps:model.expressions,editVersion:model.noteEditVersion??0});
export function mountNoteEditor({host,context,onChange,isLocked,onSelection=()=>{}}){
 const root=document.createElement('details');root.className='vocal-note-editor';
 root.innerHTML='<summary>Expression Studio · 음표별 가창 편집</summary><p>원본 악보를 수정하지 않습니다. 현재 선택한 구간과 모델에만 적용됩니다.</p><button type="button" data-note-refresh>음표 불러오기</button><label>편집할 트랙<select data-note-track></select></label><label>음표<select data-note-index></select></label><p data-note-info></p><label>가창 발음 (한글, 원문은 유지)<input data-note-lyric maxlength="80"></label><div data-pronunciation-assist><button type="button" data-note-pronunciation-review>한국어 발음 후보 비교</button><p data-note-pronunciation-preview aria-live="polite"></p><button type="button" data-note-pronunciation-apply disabled>표시된 후보 적용</button><p>음표 인접성 기반 후보입니다. 단어 경계와 실제 발음은 청취로 확인하세요.</p></div><div class="directing-presets" data-directing-advanced><span>음표 표현 프리셋 · 적용 전 미리 설정</span><div class="vocal-actions"><button type="button" data-directing-preset="neutral">중립</button><button type="button" data-directing-preset="gentle">부드럽게</button><button type="button" data-directing-preset="musical">뮤지컬</button><button type="button" data-directing-preset="firm">힘 있게</button></div></div><div data-note-pitch><p>피치 조절 · 점을 드래그하거나 두 번 클릭해 추가 · 적용 버튼으로 확정 (100 cents = 반음)</p><svg data-note-graph viewBox="0 0 300 100" width="100%" height="100" aria-label="편집 피치 곡선"><path d="M0 50H300" stroke="#aaa"/><polyline points="0,50 300,50" fill="none" stroke="#765c45" stroke-width="2"/></svg><div data-note-points></div><button type="button" data-note-add-point>＋ 피치 점</button><label><input type="checkbox" data-note-use-pitch>피치 곡선 적용</label></div><div class="vocal-fields"><label>비브라토 적용<input type="checkbox" data-note-use-vib></label><label>길이 %<input data-note-vib="length" type="number" min="0" max="100" value="0"></label><label>주기 ms<input data-note-vib="period" type="number" min="5" max="500" value="175"></label><label>깊이 cents<input data-note-vib="depth" type="number" min="5" max="200" value="25"></label><label>Fade in %<input data-note-vib="in" type="number" min="0" max="100" value="10"></label><label>Fade out %<input data-note-vib="out" type="number" min="0" max="100" value="10"></label><label>호흡감 (−100~100)<input data-note-param="breath" type="number" min="-100" max="100" placeholder="기본"></label><label>발성 강도 (−100~100)<input data-note-param="power" type="number" min="-100" max="100" placeholder="기본"></label><label>피치 표현력 (0~100)<input data-note-param="expression" type="number" min="0" max="100" placeholder="기본"></label></div><div data-directing-advanced class="directing-panel"><p>비브라토 입력 파형 · 실제 음원의 측정값이 아닙니다.</p><svg data-vibrato-preview viewBox="0 0 300 100" aria-label="비브라토 입력 파형"><path d="M10 50H290" stroke="#a9b7ad"/><polyline fill="none" stroke="#44786a" stroke-width="2"/></svg><label>다이내믹 · 음량 변화 (dB)<input data-dynamics-slider type="range" min="-120" max="60" step="5" value="0"><output data-dynamics-value>기본</output></label><label><input type="checkbox" data-dynamics-use>음표별 음량 변화 적용</label><label>첫 음소 타이밍 · 앞당김 / 늦춤<input data-onset-slider type="range" min="-60" max="60" step="1" value="0"><output data-onset-value>0 tick</output></label><p data-onset-hint>첫 음소의 시작 위치만 변경합니다. 원본 악보는 유지되며, 다른 음소와 겹치는 설정은 엔진이 거부합니다.</p></div><div class="vocal-actions"><button type="button" data-note-undo>↶ 실행 취소</button><button type="button" data-note-redo>↷ 다시 실행</button></div><div class="vocal-actions"><button type="button" data-note-apply>음표 적용</button><button type="button" data-note-reset>음표 초기화</button><button type="button" data-note-reset-all>트랙 편집·추가 음표 초기화</button></div><p data-note-status role="status" aria-live="polite"></p>';
 host.append(root);
 const q=s=>root.querySelector(s),track=q('[data-note-track]'),index=q('[data-note-index]'),pointList=q('[data-note-points]'),status=q('[data-note-status]');
 const stores=new Map();let rows=[],selected=null,points=[],lastSource=null,drag=null,pronunciationPreview=null;
 const say=s=>status.textContent=s;
 function current(){return rows.find(r=>r.id===track.value);}
 function store(r){const key=sig(r.plan,r.model);let x=stores.get(r.id);if(!x||x.key!==key){x={key,edits:new Map(),history:new DirectingHistory()};stores.set(r.id,x);}return x;}
 // -1 is an internal history-only key; never serialized as an expression edit.
 const added=m=>m.get(-1)||[],rowsOf=m=>[...m].filter(([i])=>i!==-1).map(([index,edit])=>({index,edit}));
 const applyMap=(plan,model,m)=>applyNoteEdits(plan,rowsOf(m),model,added(m));
 const expanded=r=>augmentVocalPlan(r.plan,added(store(r).edits));
 function apply(plan,model,id){const s=stores.get(id);if(!s||s.key!==sig(plan,model)||!s.edits.size)return plan;return applyMap(plan,model,s.edits);}
 function graph(){
  const svg=q('[data-note-graph]'),ns='http://www.w3.org/2000/svg';
  svg.querySelector('polyline').setAttribute('points',points.map(p=>(10+p.at*2.8)+','+(50-p.cents/5)).join(' '));
  svg.querySelectorAll('[data-pitch-handle]').forEach(e=>e.remove());
  points.forEach((p,i)=>{const h=document.createElementNS(ns,'circle');h.setAttribute('cx',10+p.at*2.8);h.setAttribute('cy',50-p.cents/5);h.setAttribute('r',5);h.dataset.pitchHandle=String(i);h.setAttribute('fill','#44786a');h.setAttribute('stroke','#fff');h.setAttribute('stroke-width','1.5');svg.append(h);});
 }
 const svg=q('[data-note-graph]');
 svg.setAttribute('aria-label','사용자 피치 편집 곡선 · 실제 합성 피치 아님');
 svg.insertAdjacentHTML('beforeend','<text x="10" y="10" font-size="8" fill="#63736b">+200¢</text><text x="10" y="97" font-size="8" fill="#63736b">−200¢</text>');
 const graphPosition=e=>{const m=svg.getScreenCTM();if(!m)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return {at:Math.round(Math.max(0,Math.min(100,(p.x-10)/2.8))),cents:Math.round(Math.max(-200,Math.min(200,(50-p.y)*5)))};};
 function graphAllowed(){try{return !!checkedRow().model.expressions.includes('pitch')&&!q('[data-note-use-pitch]').disabled;}catch{return false;}}
 svg.addEventListener('pointerdown',e=>{const h=e.target.closest('[data-pitch-handle]');if(!h||e.button!==0||!graphAllowed())return;const i=Number(h.dataset.pitchHandle);if(!points[i])return;drag={id:e.pointerId,i,selectedKey:selected.key,selectedIndex:selected.index,track:selected.id};svg.setPointerCapture(e.pointerId);e.preventDefault();});
 svg.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId||!graphAllowed()||drag.selectedKey!==selected?.key||drag.selectedIndex!==selected?.index||drag.track!==selected?.id)return;const p=graphPosition(e);if(!p)return;const i=drag.i;points[i].cents=p.cents;if(i>0&&i<points.length-1){const min=points[i-1].at+1,max=points[i+1].at-1;if(min<=max)points[i].at=Math.max(min,Math.min(max,p.at));}q('[data-note-use-pitch]').checked=true;graph();const fields=pointList.children[i]?.querySelectorAll('input');if(fields){fields[0].value=points[i].at;fields[1].value=points[i].cents;}});
 function endDrag(e){if(drag?.id===e.pointerId){drag=null;if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);drawPoints();}}
 svg.addEventListener('pointerup',endDrag);svg.addEventListener('pointercancel',endDrag);
 svg.addEventListener('dblclick',e=>{if(!graphAllowed()||points.length>=16)return;const p=graphPosition(e);if(!p||p.at<=0||p.at>=100||points.some(x=>Math.abs(x.at-p.at)<1))return;points.push({...p,shape:'io'});points.sort((x,y)=>x.at-y.at);q('[data-note-use-pitch]').checked=true;drawPoints();});
 function drawPoints(){
  pointList.replaceChildren();for(const [i,p] of points.entries()){
   const row=document.createElement('div');row.className='vocal-pitch-point';
   const field=(key,min,max,disabled)=>{const input=document.createElement('input');input.type='number';input.min=min;input.max=max;input.step=1;input.value=p[key];input.setAttribute('aria-label',key==='at'?'곡선 위치 %':'피치 cents');input.disabled=disabled;input.dataset.notePoint=key;input.oninput=()=>{p[key]=Number(input.value);graph();};row.append(input);};
   field('at',0,100,i===0||i===points.length-1);field('cents',-200,200,false);
   const shape=document.createElement('select');shape.setAttribute('aria-label','보간');shape.add(new Option('직선','l'));shape.add(new Option('완만','io'));shape.value=p.shape;shape.onchange=()=>p.shape=shape.value;row.append(shape);
   const remove=document.createElement('button');remove.type='button';remove.textContent='−';remove.setAttribute('aria-label','피치 점 삭제');remove.disabled=i===0||i===points.length-1;remove.onclick=()=>{points.splice(i,1);drawPoints();};row.append(remove);pointList.append(row);
  }graph();controls();
 }
 function controls(){
  const r=current(),locked=isLocked(),caps=new Set(r?.model.expressions||[]),i=Number(index.value),raw=r?expanded(r).notes[i]:undefined,g=r&&store(r).edits.get(i)?.geometry,n=raw&&g?geometryNote(raw,g):raw;
  for(const el of root.querySelectorAll('button,select,input'))el.disabled=locked||!n;
  q('[data-note-refresh]').disabled=locked;q('[data-note-track]').disabled=locked||!rows.length;
  if(r&&r.model.noteEditVersion!==1){for(const el of root.querySelectorAll('button,select,input'))el.disabled=true;q('[data-note-refresh]').disabled=locked;q('[data-note-track]').disabled=locked||!rows.length;q('[data-note-index]').disabled=locked||!r;say('음표별 편집을 사용하려면 최신 로컬 엔진을 설치하고 다시 연결하세요.');return;}
  q('[data-note-index]').disabled=locked||!r;q('[data-note-lyric]').disabled=locked||!n||n.lyric==='+';
   q('[data-note-pronunciation-review]').disabled=locked||!r||r.model.phonemizer!=='diffsinger-dictionary';q('[data-note-pronunciation-apply]').disabled=locked||!pronunciationPreview||!r||r.model.phonemizer!=='diffsinger-dictionary';
  q('[data-note-use-pitch]').disabled=locked||!n||!caps.has('pitch');
  q('[data-note-add-point]').disabled=locked||!n||!caps.has('pitch')||points.length>=16;
  for(const [i,p] of [...pointList.children].entries()){
   const off=locked||!n||!caps.has('pitch');const inputs=p.querySelectorAll('input');inputs[0].disabled=off||i===0||i===points.length-1;inputs[1].disabled=off;p.querySelector('select').disabled=off;p.querySelector('button').disabled=off||i===0||i===points.length-1;
  }
  q('[data-note-use-vib]').disabled=locked||!n||!caps.has('vibrato');for(const el of root.querySelectorAll('[data-note-vib]'))el.disabled=locked||!n||!caps.has('vibrato');
  for(const [key,cap] of [['breath','brec'],['power','tenc'],['expression','pexp']])q('[data-note-param="'+key+'"]').disabled=locked||!n||!caps.has(cap);
  const canDyn=!locked&&!!n&&caps.has('dyn'),canTiming=!locked&&!!n&&n.lyric!=='+'&&caps.has('phoneme-timing')&&n.duration>=4;
  q('[data-dynamics-use]').disabled=!canDyn;q('[data-dynamics-slider]').disabled=!canDyn||!q('[data-dynamics-use]').checked;
  q('[data-onset-slider]').disabled=!canTiming;
  for(const b of root.querySelectorAll('[data-directing-preset]'))b.disabled=locked||!n||!['pitch','vibrato','brec','tenc','pexp','dyn'].some(c=>caps.has(c));
  const history=r&&n?store(r).history:null;
  q('[data-note-undo]').disabled=locked||!history?.undo.length;q('[data-note-redo]').disabled=locked||!history?.redo.length;
 }
 function load(){
  pronunciationPreview=null;q('[data-note-pronunciation-preview]').textContent='';
  const r=current();if(!r){selected=null;onSelection(null);controls();return;}
  const i=Number(index.value),original=expanded(r).notes[i],g=store(r).edits.get(i)?.geometry,n=original&&g?geometryNote(original,g):original;if(!n){selected=null;onSelection(null);controls();return;}
  drag=null;selected={id:r.id,key:sig(r.plan,r.model),index:i};onSelection(i);
  const e=store(r).edits.get(i)||{};
  q('[data-note-info]').textContent='원문 '+original.lyric+' · 원본 MIDI '+original.tone+' · 가창 MIDI '+(n.tone+(r.displayShift??0))+' · '+Math.round((secondsAt(r.plan,n.position+n.duration)-secondsAt(r.plan,n.position))*1000)+'ms · 지원 '+(r.model.expressions.join(', ')||'발음만');
  q('[data-note-lyric]').value=e.lyric??n.lyric;q('[data-note-use-pitch]').checked=!!e.pitch;points=(e.pitch||[{at:0,cents:0,shape:'io'},{at:100,cents:0,shape:'io'}]).map(p=>({...p}));
  q('[data-note-use-vib]').checked=!!e.vibrato;for(const key of Object.keys(defaults))q('[data-note-vib="'+key+'"]').value=e.vibrato?.[key]??defaults[key];
  for(const k of ['breath','power','expression'])q('[data-note-param="'+k+'"]').value=e[k]??'';
  q('[data-dynamics-use]').checked=e.dynamics!==undefined;q('[data-dynamics-slider]').value=e.dynamics??0;
  const max=Math.min(60,Math.floor(n.duration/4));q('[data-onset-slider]').min=String(-Math.min(max,n.position));q('[data-onset-slider]').max=String(max);q('[data-onset-slider]').value=e.onsetTicks??0;
  updateDirecting();say(store(r).edits.size+'개 음표 편집됨');drawPoints();
 }
 function refresh(){
  try{rows=context();const previous=track.value;track.replaceChildren();for(const r of rows)track.add(new Option(r.name,r.id));if(rows.some(r=>r.id===previous))track.value=previous;selectTrack();}
  catch(e){rows=[];selected=null;track.replaceChildren();index.replaceChildren();say(e.message);controls();}
 }
 function selectTrack(){const r=current(),prev=index.value;index.replaceChildren();if(r){for(const [i,n] of expanded(r).notes.entries())index.add(new Option((i+1)+' · '+n.lyric+' · MIDI '+n.tone,String(i)));if(prev!==''&&index.options[Number(prev)])index.value=prev;}load();}
 function checkedRow(){const r=current(),fresh=context().find(x=>x.id===selected?.id);if(!r||!fresh||fresh.model.noteEditVersion!==1||isLocked()||sig(fresh.plan,fresh.model)!==selected?.key)throw Error('악보·구간·모델이 변경되었습니다. 음표를 다시 불러오세요.');return fresh;}
 function updateDirecting(){
  const r=current(),i=Number(index.value),raw=r?expanded(r).notes[i]:undefined,g=r&&store(r).edits.get(i)?.geometry,n=raw&&g?geometryNote(raw,g):raw,v=Object.fromEntries(Object.keys(defaults).map(k=>[k,Number(q('[data-note-vib="'+k+'"]').value)]));
  const ms=n?1000*(secondsAt(r.plan,n.position+n.duration)-secondsAt(r.plan,n.position)):0;
  const wave=vibratoPreview({...v,length:q('[data-note-use-vib]').checked?v.length:0},ms);
  q('[data-vibrato-preview] polyline').setAttribute('points',wave.map(p=>(10+p.at*2.8)+','+(50-p.cents/5)).join(' '));
  q('[data-dynamics-value]').textContent=q('[data-dynamics-use]').checked?(Number(q('[data-dynamics-slider]').value)/10).toFixed(1)+' dB':'기본';
  const ticks=Number(q('[data-onset-slider]').value),dt=n?1000*(secondsAt(r.plan,n.position+ticks)-secondsAt(r.plan,n.position)):0;
  q('[data-onset-value]').textContent=ticks+' tick · '+Math.round(dt)+' ms (악보 템포 기준)';
 }
 function changeEdits(r,mutate){const s=store(r),before=new Map(s.edits),next=new Map(s.edits);mutate(next);applyMap(r.plan,r.model,next);const changed=s.history.record(before,next);s.edits=next;if(changed)onChange();controls();return s;}
 for(const key of ['undo','redo'])q('[data-note-'+key+']').onclick=()=>{try{const r=checkedRow(),s=store(r),next=s.history.step(key,s.edits);if(!next)return;s.edits=next;onChange();refresh();say(key==='undo'?'실행 취소 완료 · 다시 생성하세요.':'다시 실행 완료 · 다시 생성하세요.');}catch(e){say(e.message);}};
 for(const b of root.querySelectorAll('[data-directing-preset]'))b.onclick=()=>{try{const r=checkedRow(),e=directingPreset(b.dataset.directingPreset,r.model.expressions);
  if(e.pitch){q('[data-note-use-pitch]').checked=true;points=e.pitch;}
  if(e.vibrato){q('[data-note-use-vib]').checked=true;for(const k of Object.keys(defaults))q('[data-note-vib="'+k+'"]').value=e.vibrato[k];}
  for(const k of ['breath','power','expression'])if(e[k]!==undefined)q('[data-note-param="'+k+'"]').value=e[k];
  if(e.dynamics!==undefined){q('[data-dynamics-use]').checked=true;q('[data-dynamics-slider]').value=e.dynamics;}
  updateDirecting();drawPoints();say('프리셋 준비 완료 · 음표 적용 버튼으로 확정하세요.');}catch(e){say(e.message);}};
 root.addEventListener('input',e=>{if(e.target.matches('[data-note-vib],[data-note-use-vib],[data-dynamics-slider],[data-dynamics-use],[data-onset-slider]')){updateDirecting();controls();}});
 root.addEventListener('change',e=>{if(e.target.matches('[data-note-use-vib],[data-dynamics-use]')){updateDirecting();controls();}});
 q('[data-note-pronunciation-review]').onclick=()=>{try{
   const r=checkedRow();if(r.model.phonemizer!=='diffsinger-dictionary')throw Error('사전 기반 보컬에서만 후보를 제공합니다.');
   const effective=apply(r.plan,r.model,r.id),changes=suggestKoreanPronunciation(effective.notes);pronunciationPreview=null;
   const out=q('[data-note-pronunciation-preview]');if(changes.length>24){out.textContent='후보가 24개를 초과합니다. 짧은 마디 구간을 선택해 비교하세요.';}else if(!changes.length){out.textContent='검토할 후보가 없습니다.';}else{pronunciationPreview={id:r.id,key:JSON.stringify(effective),changes};out.textContent=changes.map(c=>(c.index+1)+'번 '+c.original+' → '+c.lyric+' ('+c.reasons.join(', ')+')').join(' / ');}controls();
  }catch(e){pronunciationPreview=null;say(e.message);controls();}};
 q('[data-note-pronunciation-apply]').onclick=()=>{try{
   const r=checkedRow(),preview=pronunciationPreview;if(!preview||preview.id!==r.id||preview.key!==JSON.stringify(apply(r.plan,r.model,r.id)))throw Error('편집 조건이 변경되었습니다. 발음 후보를 다시 비교하세요.');
   changeEdits(r,edits=>{for(const c of preview.changes){const existing=edits.get(c.index)||{};if(existing.lyric!==undefined)throw Error('수동 발음 편집은 덮어쓰지 않습니다.');edits.set(c.index,{...existing,lyric:c.lyric});}});load();say('발음 후보 적용 완료 · 다시 생성하여 원본과 비교하세요.');
  }catch(e){pronunciationPreview=null;say(e.message);controls();}};
 q('[data-note-refresh]').onclick=refresh;track.onchange=selectTrack;index.onchange=load;
 q('[data-note-add-point]').onclick=()=>{if(points.length>=16)return;let i=0;for(let j=1;j<points.length-1;j++)if(points[j+1].at-points[j].at>points[i+1].at-points[i].at)i=j;const a=points[i],b=points[i+1];if(b.at-a.at<2)return;points.splice(i+1,0,{at:Math.round((a.at+b.at)/2),cents:Math.round((a.cents+b.cents)/2),shape:'io'});drawPoints();};
 q('[data-note-apply]').onclick=()=>{try{const r=checkedRow(),original=expanded(r).notes[selected.index],geometry=store(r).edits.get(selected.index)?.geometry,n=geometry?geometryNote(original,geometry):original,e={};const lyric=q('[data-note-lyric]').value.trim();if(lyric!==n.lyric)e.lyric=lyric;
  if(q('[data-note-use-pitch]').checked)e.pitch=points.map(p=>({...p}));
  if(q('[data-note-use-vib]').checked)e.vibrato=Object.fromEntries(Object.keys(defaults).map(k=>[k,Number(q('[data-note-vib="'+k+'"]').value)]));
  for(const k of ['breath','power','expression']){const el=q('[data-note-param="'+k+'"]');if(!el.disabled&&el.value!=='')e[k]=Number(el.value);}
  if(!q('[data-dynamics-use]').disabled&&q('[data-dynamics-use]').checked)e.dynamics=Number(q('[data-dynamics-slider]').value);
  if(!q('[data-onset-slider]').disabled&&Number(q('[data-onset-slider]').value)!==0)e.onsetTicks=Number(q('[data-onset-slider]').value);
  validateNoteEdit(e,n,r.model);if(geometry)e.geometry=geometry;const s=changeEdits(r,edits=>{if(Object.keys(e).length)edits.set(selected.index,e);else edits.delete(selected.index);});
  say('적용 완료 · '+s.edits.size+'개 음표 편집됨 · 다시 생성하세요.');
 }catch(e){say(e.message);}};
 q('[data-note-reset]').onclick=()=>{try{const r=checkedRow();changeEdits(r,edits=>edits.delete(selected.index));load();}catch(e){say(e.message);}};
 q('[data-note-reset-all]').onclick=()=>{try{const r=checkedRow();changeEdits(r,edits=>edits.clear());refresh();}catch(e){say(e.message);}};
 root.addEventListener('toggle',()=>{if(root.open&&(!selected||!current()))refresh();});
 function sync(){if(!root.open)return;let next;try{next=context();}catch{next=[];}
  const nextSig=JSON.stringify(next.map(r=>[r.id,sig(r.plan,r.model),r.displayShift??0]));if(nextSig!==lastSource){lastSource=nextSig;refresh();}else controls();
 }
 return {apply,sync,create:(id,n,guard=()=>{})=>{if(isLocked())throw Error('작업 중에는 편집할 수 없습니다.');const r=context().find(x=>x.id===id);if(!r||id!=='single'||r.model.noteEditVersion!==1)throw Error('최신 단일 가창 엔진을 연결하세요.');const before=expanded(r);const proposed=[...added(store(r).edits),structuredClone(n)];const after=augmentVocalPlan(r.plan,proposed);const at=after.notes.findIndex(x=>x.position===n.position);if(at<0||after.notes.length!==before.notes.length+1)throw Error('추가 가창 음표 위치 오류');changeEdits(r,m=>{const shifted=rowsOf(m).map(({index,edit})=>[index>=at?index+1:index,edit]);m.clear();for(const [i,v] of shifted)m.set(i,v);m.set(-1,proposed);guard(applyMap(r.plan,r.model,m));});if(root.open)refresh();return at;},lyric:(id,i,value)=>{if(isLocked())throw Error('작업 중에는 편집할 수 없습니다.');const r=context().find(x=>x.id===id);if(!r||r.model.noteEditVersion!==1||!Number.isInteger(i)||!expanded(r).notes[i]||expanded(r).notes[i].lyric==='+')throw Error('발음 편집을 지원하지 않는 음표입니다.');changeEdits(r,edits=>{const e={...edits.get(i)};if(value===expanded(r).notes[i].lyric)delete e.lyric;else e.lyric=value;if(Object.keys(e).length)edits.set(i,e);else edits.delete(i);});if(root.open)load();},pitch:(id,i,points)=>{if(isLocked())throw Error('작업 중에는 편집할 수 없습니다.');const r=context().find(x=>x.id===id);if(!r||r.model.noteEditVersion!==1||!r.model.expressions.includes('pitch')||!Number.isInteger(i)||!expanded(r).notes[i])throw Error('선택한 모델에서 피치 편집을 지원하지 않습니다.');changeEdits(r,edits=>{const e={...edits.get(i)};if(points===null)delete e.pitch;else e.pitch=structuredClone(points);if(Object.keys(e).length)edits.set(i,e);else edits.delete(i);});if(root.open)load();},geometry:(id,indices,delta,guard=()=>{})=>{if(isLocked())throw Error('작업 중에는 편집할 수 없습니다.');const r=context().find(x=>x.id===id);if(!r||r.model.noteEditVersion!==1)throw Error('최신 보컬 엔진을 연결하세요.');if(!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length||!indices.every(i=>Number.isInteger(i)&&expanded(r).notes[i])||!['tone','position','duration'].every(k=>Number.isSafeInteger(delta[k])))throw Error('음표 선택 또는 이동 오류');changeEdits(r,edits=>{for(const i of indices){const e={...edits.get(i)},g=e.geometry||{tone:0,position:0,duration:0};const next={tone:g.tone+delta.tone,position:g.position+delta.position,duration:g.duration+delta.duration};if(Object.values(next).some(Boolean))e.geometry=next;else delete e.geometry;if(Object.keys(e).length)edits.set(i,e);else edits.delete(i);}guard(applyMap(r.plan,r.model,edits));});if(root.open)load();},history:(id,direction,guard=()=>{})=>{if(isLocked())return false;const r=context().find(x=>x.id===id);if(!r)return false;const s=store(r),entries=direction==='undo'?s.history.undo:s.history.redo,entry=entries.at(-1);if(!entry)return false;const candidate=new Map(JSON.parse(direction==='undo'?entry.a:entry.b));guard(applyMap(r.plan,r.model,candidate));const next=s.history.step(direction,s.edits);if(!next)return false;s.edits=next;onChange();if(root.open)refresh();return true;},selectNote:i=>{if(isLocked())return false;root.open=true;refresh();if(!current()||!index.options[i])return false;index.value=String(i);load();return true;},snapshot:()=>context().flatMap(r=>{const s=stores.get(r.id);return s&&s.key===sig(r.plan,r.model)&&s.edits.size?[{id:r.id,edits:structuredClone(rowsOf(s.edits)),...(added(s.edits).length?{addedNotes:structuredClone(added(s.edits))}:{})}]:[];}),restore:groups=>{const fresh=context();const next=new Map();for(const g of groups){const r=fresh.find(r=>r.id===g.id);if(!r)throw Error('복원할 음표 트랙 없음');const m=new Map(g.edits.map(e=>[e.index,structuredClone(e.edit)]));if(g.addedNotes?.length)m.set(-1,structuredClone(g.addedNotes));applyMap(r.plan,r.model,m);next.set(r.id,{key:sig(r.plan,r.model),edits:m,history:new DirectingHistory()});}stores.clear();for(const [id,s] of next)stores.set(id,s);lastSource=null;refresh();},clear:()=>{stores.clear();selected=null;rows=[];lastSource=null;refresh();}};
}
