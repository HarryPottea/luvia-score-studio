import {regionPlan,PreviewSlots} from './vocal-iteration.js';
import {renderIdentity} from './vocal-workflow.js';
import {verifyClip} from './vocal-ensemble-core.js';
import {pronunciationComparison} from './vocal-korean-pronunciation.js';
export function mountIterationPanel({host,cache,getInputs,getFull,getDoc,getSource,render,locked,setLock,pauseMain,onMetrics}){
 const root=document.createElement('section');root.className='vocal-iteration';root.innerHTML='<h4>QUICK REVIEW / 구간 미리 듣기</h4><p>현재 편집을 보존한 채 필요한 마디만 합성합니다. A/B는 같은 악보·같은 구간의 이전 표현과 새 표현을 비교합니다.</p><div class="vocal-fields"><label>시작 마디<input type="number" data-region-from min="1" value="1"></label><label>끝 마디<input type="number" data-region-to min="1" value="1"></label></div><div class="vocal-actions"><button type="button" data-region-selected>악보 선택 마디</button><button type="button" data-region-render>구간 미리 생성</button><button type="button" data-region-listen>구간 듣기</button></div><p data-region-info role="status" aria-live="polite"></p><div class="vocal-actions"><button type="button" data-compare-pin="A">A에 저장</button><button type="button" data-compare-pin="B">B에 저장</button><button type="button" data-compare-play="A">A 듣기</button><button type="button" data-compare-play="B">B 듣기</button><button type="button" data-compare-clear>비교 비우기</button><button type="button" data-pronunciation-ab>한국어 발음 A/B 생성</button></div><p data-compare-info></p><audio data-review-audio controls hidden></audio><p data-review-cache></p>';
 host.append(root);const q=s=>root.querySelector(s),audio=q('[data-review-audio]'),slots=new PreviewSlots(cache);let clip=null,url=null,active=null,epoch=0,hits=0,misses=0;
 const say=t=>q('[data-region-info]').textContent=t;
 const settings=()=>({from:Number(q('[data-region-from]').value),to:Number(q('[data-region-to]').value)});
 function inputs(){const x=getInputs(),s=settings();const plan=regionPlan(x.plan,s.from,s.to);return {...x,plan,identity:renderIdentity({...x,plan}),doc:getDoc(),source:getSource()};}
 function fresh(){if(!clip)return false;try{const x=inputs();return x.identity===clip.identity&&x.doc===clip.doc&&x.source===clip.source&&cache.items.has(clip.identity);}catch{return false;}}
 function stop(){audio.pause();audio.hidden=true;audio.removeAttribute('src');audio.load();if(url)URL.revokeObjectURL(url);url=null;active=null;}
 function clear(){epoch++;clip=null;slots.clear();stop();for(const e of root.querySelectorAll('[data-compare-play],[data-compare-pin],[data-compare-clear],[data-region-listen]'))e.disabled=true;q('[data-compare-info]').textContent='A · 비어 있음   |   B · 비어 있음';say('미리 듣기 및 비교 음원을 비웠습니다.');}
 function sync(){
  const doc=getDoc(),source=getSource();slots.prune();
  if(Object.values(slots.slots).some(s=>s&&(s.doc!==doc||s.source!==source))||clip&&(clip.doc!==doc||clip.source!==source)){clear();}
  if(active&&((active==='region'&&!fresh())||(['A','B'].includes(active)&&!slots.slots[active])))stop();
  const off=locked(),can=fresh(),full=getFull(),pin=can?clip:full;
  for(const e of root.querySelectorAll('button,input'))e.disabled=off;
  q('[data-region-listen]').disabled=off||!can;
  for(const k of ['A','B']){
   q('[data-compare-pin="'+k+'"]').disabled=off||!pin||!cache.items.has(pin.identity);
   q('[data-compare-play="'+k+'"]').disabled=off||!slots.slots[k];
  }
  q('[data-compare-clear]').disabled=off||!Object.values(slots.slots).some(Boolean);
  let eligible=false;try{const m=getInputs().model;eligible=m.phonemizer==='diffsinger-dictionary'&&m.noteEditVersion===1;}catch{}q('[data-pronunciation-ab]').disabled=off||!eligible;
  q('[data-compare-info]').textContent=['A','B'].map(k=>k+' · '+(slots.slots[k]?slots.slots[k].label+' / '+slots.slots[k].range+'마디 · 저장한 표현':'비어 있음')).join('   |   ');
  q('[data-review-cache]').textContent='구간 캐시 재사용 '+hits+'회 · 신규 생성 '+misses+'회 · 음원 캐시 '+(cache.size/1048576).toFixed(1)+' / '+(cache.limit/1048576)+' MiB';onMetrics?.({hits,misses});
 }
 function play(bytes,label){const seek=active&&['A','B'].includes(active)&&['A','B'].includes(label)?audio.currentTime:0;stop();pauseMain();url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));audio.src=url;audio.hidden=false;active=label;const wanted=url;audio.addEventListener('loadedmetadata',()=>{if(url===wanted&&seek>0)audio.currentTime=Math.min(seek,Math.max(0,audio.duration-.01));},{once:true});audio.play().catch(()=>{});say(label+' · 저장된 가창 미리 듣기 (내보내기 결과와 별개)');}
 q('[data-region-render]').onclick=async()=>{if(locked())return;let x;try{x=inputs();}catch(e){say(e.message);return;}const ticket=++epoch,started=performance.now();stop();clip=null;setLock(true);try{let bytes=cache.get(x.identity),reused=!!bytes;if(!bytes){bytes=await render(x);verifyClip(bytes,x.plan);}
 const latest=inputs();if(ticket!==epoch||latest.doc!==x.doc||latest.source!==x.source||latest.identity!==x.identity)throw Error('악보 또는 가창 조건 변경으로 미리 듣기 결과 폐기');
 if(!reused){cache.set(x.identity,bytes);misses++;}else hits++;clip=x;say((reused?'구간 캐시 재사용':'구간 생성 완료')+' · '+((performance.now()-started)/1000).toFixed(2)+'초 · '+x.plan.startMeasure+'–'+(x.plan.startMeasure+x.plan.measures.length-1)+'마디');}
 catch(e){say(e.message);}finally{setLock(false);sync();}};
 q('[data-pronunciation-ab]').onclick=async()=>{if(locked())return;
  let x,pair;try{x=inputs();pair=pronunciationComparison(x.plan,x.model);}catch(e){say(e.message);return;}
  const stamp=++epoch,variants=[pair.a,pair.b].map(plan=>({...x,plan,identity:renderIdentity({...x,plan})}));
  const valid=()=>{const now=inputs();return stamp===epoch&&now.doc===x.doc&&now.source===x.source&&now.identity===x.identity;};
  stop();pauseMain();setLock(true);
  try{
   const clips=[];
   for(const [i,v] of variants.entries()){
    say((i?'B 후보':'A 원본')+' 실제 가창 생성 중…');let bytes=cache.get(v.identity);
    if(!bytes){bytes=await render(v);misses++;}else hits++;
    verifyClip(bytes,v.plan);if(!valid())throw Error('가창 조건 변경으로 비교 결과 폐기');clips.push(bytes);
   }
   if(variants[0].identity===variants[1].identity||clips.reduce((n,b)=>n+b.byteLength,0)>cache.limit)throw Error('발음 비교 캐시 범위 오류');
   if(!valid())throw Error('가창 조건 변경으로 비교 결과 폐기');
   for(const [i,v] of variants.entries())cache.set(v.identity,clips[i]);
   if(!variants.every(v=>cache.items.has(v.identity)))throw Error('비교 캐시 용량 부족');
   slots.clear();slots.pin('A',variants[0]);slots.pin('B',variants[1]);clip=null;
   say('A 원본 / B 발음 후보 · '+pair.changes.map(c=>c.original+'→'+c.lyric).join(', ')+' · 실제 청취 후 판단하세요. 프로젝트는 변경하지 않았습니다.');
  }catch(e){say(e.message);}finally{setLock(false);sync();}
 };
 q('[data-region-listen]').onclick=()=>{if(!locked()&&fresh()){const b=cache.get(clip.identity);if(b)play(b,'region');}};
 for(const k of ['A','B']){
  q('[data-compare-pin="'+k+'"]').onclick=()=>{if(locked())return;try{const p=fresh()?clip:getFull();if(!p)throw Error('먼저 가창을 생성하세요.');slots.pin(k,p);say(k+' 저장 완료 · '+p.model.label);sync();}catch(e){say(e.message);}};
  q('[data-compare-play="'+k+'"]').onclick=()=>{if(locked())return;const b=slots.get(k,getDoc(),getSource());if(b)play(b,k);else say('캐시에서 제거되었거나 악보가 변경되었습니다.');sync();};
 }
 q('[data-compare-clear]').onclick=()=>{if(locked())return;slots.clear();stop();sync();say('비교를 비웠습니다.');};
 q('[data-region-selected]').onclick=()=>{if(locked())return;const a=[...document.querySelectorAll('#jwoo-bar-strip .jwoo-bar-chip')].map((c,i)=>c.classList.contains('is-selected')?i+1:0).filter(Boolean);if(!a.length){say('악보에서 마디를 먼저 선택하세요.');return;}q('[data-region-from]').value=a[0];q('[data-region-to]').value=a.at(-1);sync();};
 root.addEventListener('input',e=>{if(e.target.matches('[data-region-from],[data-region-to]'))sync();});
 audio.addEventListener('play',pauseMain);
 return {sync,clear,stop,close:()=>{epoch++;stop();},settings,restore:s=>{clear();q('[data-region-from]').value=s?.from??1;q('[data-region-to]').value=s?.to??1;sync();}};
}
