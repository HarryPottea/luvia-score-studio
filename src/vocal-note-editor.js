// Session-only note editor; score and render-note identities are deliberately separate.
import {applyNoteEdits,validateNoteEdit,secondsAt} from './vocal-core.js';
const defaults={length:0,period:175,depth:25,in:10,out:10};
const sig=(plan,model)=>JSON.stringify({plan,model:model.id,phonemizer:model.phonemizer??'korean-legacy',caps:model.expressions,editVersion:model.noteEditVersion??0});
export function mountNoteEditor({host,context,onChange,isLocked}){
 const root=document.createElement('details');root.className='vocal-note-editor';
 root.innerHTML='<summary>Expression Studio · 음표별 가창 편집</summary><p>원본 악보를 수정하지 않습니다. 현재 선택한 구간과 모델에만 적용됩니다.</p><button type="button" data-note-refresh>음표 불러오기</button><label>편집할 트랙<select data-note-track></select></label><label>음표<select data-note-index></select></label><p data-note-info></p><label>가창 발음 (한글, 원문은 유지)<input data-note-lyric maxlength="80"></label><div data-note-pitch><p>피치 곡선 · 음표 길이 % / cents (100 cents = 반음)</p><svg data-note-graph viewBox="0 0 300 100" width="100%" height="100" aria-label="편집 피치 곡선"><path d="M0 50H300" stroke="#aaa"/><polyline points="0,50 300,50" fill="none" stroke="#765c45" stroke-width="2"/></svg><div data-note-points></div><button type="button" data-note-add-point>＋ 피치 점</button><label><input type="checkbox" data-note-use-pitch>피치 곡선 적용</label></div><div class="vocal-fields"><label>비브라토 적용<input type="checkbox" data-note-use-vib></label><label>길이 %<input data-note-vib="length" type="number" min="0" max="100" value="0"></label><label>주기 ms<input data-note-vib="period" type="number" min="5" max="500" value="175"></label><label>깊이 cents<input data-note-vib="depth" type="number" min="5" max="200" value="25"></label><label>Fade in %<input data-note-vib="in" type="number" min="0" max="100" value="10"></label><label>Fade out %<input data-note-vib="out" type="number" min="0" max="100" value="10"></label><label>호흡감 (−100~100)<input data-note-param="breath" type="number" min="-100" max="100" placeholder="기본"></label><label>발성 강도 (−100~100)<input data-note-param="power" type="number" min="-100" max="100" placeholder="기본"></label><label>피치 표현력 (0~100)<input data-note-param="expression" type="number" min="0" max="100" placeholder="기본"></label></div><div class="vocal-actions"><button type="button" data-note-apply>음표 적용</button><button type="button" data-note-reset>음표 초기화</button><button type="button" data-note-reset-all>트랙 편집 초기화</button></div><p data-note-status role="status" aria-live="polite"></p>';
 host.append(root);
 const q=s=>root.querySelector(s),track=q('[data-note-track]'),index=q('[data-note-index]'),pointList=q('[data-note-points]'),status=q('[data-note-status]');
 const stores=new Map();let rows=[],selected=null,points=[],lastSource=null;
 const say=s=>status.textContent=s;
 function current(){return rows.find(r=>r.id===track.value);}
 function store(r){const key=sig(r.plan,r.model);let x=stores.get(r.id);if(!x||x.key!==key){x={key,edits:new Map()};stores.set(r.id,x);}return x;}
 function apply(plan,model,id){const s=stores.get(id);if(!s||s.key!==sig(plan,model)||!s.edits.size)return plan;return applyNoteEdits(plan,[...s.edits].map(([index,edit])=>({index,edit})),model);}
 function graph(){q('[data-note-graph] polyline').setAttribute('points',points.map(p=>((p.at/100)*300)+','+(50-p.cents/4)).join(' '));}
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
  const r=current(),locked=isLocked(),caps=new Set(r?.model.expressions||[]),n=r?.plan.notes[Number(index.value)];
  for(const el of root.querySelectorAll('button,select,input'))el.disabled=locked||!n;
  q('[data-note-refresh]').disabled=locked;q('[data-note-track]').disabled=locked||!rows.length;
  if(r&&r.model.noteEditVersion!==1){for(const el of root.querySelectorAll('button,select,input'))el.disabled=true;q('[data-note-refresh]').disabled=locked;q('[data-note-track]').disabled=locked||!rows.length;q('[data-note-index]').disabled=locked||!r;say('음표별 편집을 사용하려면 최신 로컬 엔진을 설치하고 다시 연결하세요.');return;}
  q('[data-note-index]').disabled=locked||!r;q('[data-note-lyric]').disabled=locked||!n||n.lyric==='+';
  q('[data-note-use-pitch]').disabled=locked||!n||!caps.has('pitch');
  q('[data-note-add-point]').disabled=locked||!n||!caps.has('pitch')||points.length>=16;
  for(const [i,p] of [...pointList.children].entries()){
   const off=locked||!n||!caps.has('pitch');const inputs=p.querySelectorAll('input');inputs[0].disabled=off||i===0||i===points.length-1;inputs[1].disabled=off;p.querySelector('select').disabled=off;p.querySelector('button').disabled=off||i===0||i===points.length-1;
  }
  q('[data-note-use-vib]').disabled=locked||!n||!caps.has('vibrato');for(const el of root.querySelectorAll('[data-note-vib]'))el.disabled=locked||!n||!caps.has('vibrato');
  for(const [key,cap] of [['breath','brec'],['power','tenc'],['expression','pexp']])q('[data-note-param="'+key+'"]').disabled=locked||!n||!caps.has(cap);
 }
 function load(){
  const r=current();if(!r){selected=null;controls();return;}
  const i=Number(index.value),n=r.plan.notes[i];if(!n){selected=null;controls();return;}
  selected={id:r.id,key:sig(r.plan,r.model),index:i};
  const e=store(r).edits.get(i)||{};
  q('[data-note-info]').textContent='원문 '+n.lyric+' · MIDI '+n.tone+' · '+Math.round((secondsAt(r.plan,n.position+n.duration)-secondsAt(r.plan,n.position))*1000)+'ms · 지원 '+(r.model.expressions.join(', ')||'발음만');
  q('[data-note-lyric]').value=e.lyric??n.lyric;q('[data-note-use-pitch]').checked=!!e.pitch;points=(e.pitch||[{at:0,cents:0,shape:'io'},{at:100,cents:0,shape:'io'}]).map(p=>({...p}));
  q('[data-note-use-vib]').checked=!!e.vibrato;for(const key of Object.keys(defaults))q('[data-note-vib="'+key+'"]').value=e.vibrato?.[key]??defaults[key];
  for(const k of ['breath','power','expression'])q('[data-note-param="'+k+'"]').value=e[k]??'';
  say(store(r).edits.size+'개 음표 편집됨');drawPoints();
 }
 function refresh(){
  try{rows=context();const previous=track.value;track.replaceChildren();for(const r of rows)track.add(new Option(r.name,r.id));if(rows.some(r=>r.id===previous))track.value=previous;selectTrack();}
  catch(e){rows=[];selected=null;track.replaceChildren();index.replaceChildren();say(e.message);controls();}
 }
 function selectTrack(){const r=current(),prev=index.value;index.replaceChildren();if(r){for(const [i,n] of r.plan.notes.entries())index.add(new Option((i+1)+' · '+n.lyric+' · MIDI '+n.tone,String(i)));if(prev!==''&&index.options[Number(prev)])index.value=prev;}load();}
 function checkedRow(){const r=current(),fresh=context().find(x=>x.id===selected?.id);if(!r||!fresh||fresh.model.noteEditVersion!==1||isLocked()||sig(fresh.plan,fresh.model)!==selected?.key)throw Error('악보·구간·모델이 변경되었습니다. 음표를 다시 불러오세요.');return fresh;}
 q('[data-note-refresh]').onclick=refresh;track.onchange=selectTrack;index.onchange=load;
 q('[data-note-add-point]').onclick=()=>{if(points.length>=16)return;let i=0;for(let j=1;j<points.length-1;j++)if(points[j+1].at-points[j].at>points[i+1].at-points[i].at)i=j;const a=points[i],b=points[i+1];if(b.at-a.at<2)return;points.splice(i+1,0,{at:Math.round((a.at+b.at)/2),cents:Math.round((a.cents+b.cents)/2),shape:'io'});drawPoints();};
 q('[data-note-apply]').onclick=()=>{try{const r=checkedRow(),n=r.plan.notes[selected.index],e={};const lyric=q('[data-note-lyric]').value.trim();if(lyric!==n.lyric)e.lyric=lyric;
  if(q('[data-note-use-pitch]').checked)e.pitch=points.map(p=>({...p}));
  if(q('[data-note-use-vib]').checked)e.vibrato=Object.fromEntries(Object.keys(defaults).map(k=>[k,Number(q('[data-note-vib="'+k+'"]').value)]));
  for(const k of ['breath','power','expression']){const el=q('[data-note-param="'+k+'"]');if(!el.disabled&&el.value!=='')e[k]=Number(el.value);}
  validateNoteEdit(e,n,r.model);const s=store(r);if(Object.keys(e).length)s.edits.set(selected.index,e);else s.edits.delete(selected.index);
  onChange();say('적용 완료 · '+s.edits.size+'개 음표 편집됨 · 다시 생성하세요.');
 }catch(e){say(e.message);}};
 q('[data-note-reset]').onclick=()=>{try{const r=checkedRow();store(r).edits.delete(selected.index);onChange();load();}catch(e){say(e.message);}};
 q('[data-note-reset-all]').onclick=()=>{try{const r=checkedRow();store(r).edits.clear();onChange();load();}catch(e){say(e.message);}};
 root.addEventListener('toggle',()=>{if(root.open)refresh();});
 function sync(){if(!root.open)return;let next;try{next=context();}catch{next=[];}
  const nextSig=JSON.stringify(next.map(r=>[r.id,sig(r.plan,r.model)]));if(nextSig!==lastSource){lastSource=nextSig;refresh();}else controls();
 }
 return {apply,sync,snapshot:()=>context().flatMap(r=>{const s=stores.get(r.id);return s&&s.key===sig(r.plan,r.model)&&s.edits.size?[{id:r.id,edits:[...s.edits].map(([index,edit])=>({index,edit:structuredClone(edit)}))}]:[];}),restore:groups=>{const fresh=context();const next=new Map();for(const g of groups){const r=fresh.find(r=>r.id===g.id);if(!r)throw Error('복원할 음표 트랙 없음');applyNoteEdits(r.plan,g.edits,r.model);next.set(r.id,{key:sig(r.plan,r.model),edits:new Map(g.edits.map(e=>[e.index,structuredClone(e.edit)]))});}stores.clear();for(const [id,s] of next)stores.set(id,s);lastSource=null;refresh();},clear:()=>{stores.clear();selected=null;rows=[];lastSource=null;refresh();}};
}
