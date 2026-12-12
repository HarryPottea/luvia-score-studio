// Timing editor, independent timeline and immutable pitch-stage input.
import {createTimingHistory,timingAnchors,splitSegment,mergeSegments,timingBody,groupTimingEdit} from './vocal-timing.js';
import {readPcmWav} from './vocal-workflow.js';
import {sha256} from './vocal-project.js';
import {validateAnalysis} from './vocal-analysis.js';
import {suggestedTimingAnchors,occupiedRestConflicts,splitProtectedVowel} from './vocal-pronunciation-protection.js';
import {studioClockPosition,studioPlaybackWindow,studioBufferWindow} from './vocal-desktop-transport.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function mountTimingPanel({host,getBase,canPrepareBase=()=>false,prepareBase=async()=>null,request,available,locked,setLock,saveTuned,pauseOther,onView=()=>{},onSelect=()=>{},onOutput=()=>{},onClock=()=>{},onCommit=()=>{},onHistory=null,canUseHistory=null,deferRender=()=>false,onPreparedListen=()=>false,onPreparedStop=()=>{},preparedPlaying=()=>false,sourceAnalysis=()=>null,onOutputState=()=>{}}){
 const box=el('section');box.className='vw-timing';box.dataset.timingPanel='';box.hidden=true;
 const title=el('h3','TIMING / 실제 음원 시간 편집'),toolbar=el('div');toolbar.className='vw-tuning-tools';
 const button=(text,id,fn)=>{const b=el('button',text);b.type='button';b.dataset.timingAction=id;b.onclick=fn;toolbar.append(b);return b;};
 const split=button('시간 구간 분할','split',()=>{if(!canEdit())return;const s=history.value[selected];if(s)change(()=>splitSegment(history.value,selected,Math.round(s.start+(s.end-s.start)*splitAt.value/100),pcm.rate));});
 const merge=button('다음 시간 구간 병합','merge',()=>{if(canEdit())change(()=>mergeSegments(history.value,selected));});
 split.title='시간 구간만 나눕니다. 분석 음높이와 원본 음표는 그대로입니다.';
 merge.title='연속되고 길이 비율이 같은 시간 구간만 병합합니다.';
 const undo=button('↶ 실행 취소','undo',()=>onHistory?onHistory('undo'):step('undo')),redo=button('↷ 다시 실행','redo',()=>onHistory?onHistory('redo'):step('redo'));
 const reset=button('시간 편집 초기화','reset',()=>{if(canEdit()&&history.reset()){onCommit();selected=0;finishEdit();}});
 const apply=button('현재 시간 편집 처리','apply',()=>{if(deferRender()){previewEdited();return;}if(!base&&canPrepareBase()){void prepareBase().then(()=>sync());return;}void process();});
 const original=button('A 원본 구간 듣기','original',()=>void play(false)),tuned=button('B 편집 구간 듣기','tuned',()=>{if(deferRender())previewEdited();else void play(true);}),stop=button('정지','stop',()=>{onPreparedStop();stopAudio();sync();}),save=button('시간 편집 WAV 저장','save',()=>{
  if(valid()){const out=output;void saveTuned(out.bytes,()=>output===out&&valid(),'timed-vocal');return;}
  if(!canPrepareOutput())return;
  const captured=source,stamp=editRevision,current=()=>source===captured&&editRevision===stamp;
  void saveTuned(async()=>{const out=await prepareOutput();if(!out||!current())throw Error('최신 시간 편집 WAV 준비 실패');return out.bytes;},current,'timed-vocal');
 });
 const fields=el('div');fields.className='vw-tuning-fields';
 function field(label,id,min,max,step,parent=fields){const l=el('label',label),i=el('input');i.type='number';i.min=min;i.max=max;i.step=step;i.dataset.timingField=id;i.setAttribute('aria-label',label);l.append(i);parent.append(l);return i;}
 const at=field('시작 위치 (초)','at',0,600,.01),length=field('길이 (초)','length',.08,600,.01),splitAt=field('분할 위치 (%)','split',1,99,1);splitAt.value='50';
 const loopStart=field('반복 시작 (초)','loop-start',0,600,.01),loopEnd=field('반복 끝 (초)','loop-end',.01,610,.01);
 const loopLabel=el('label','구간 반복 '),loop=el('input');loop.type='checkbox';loop.checked=true;loopLabel.append(loop);fields.append(loopLabel);
 const choice=el('select');choice.setAttribute('aria-label','시간 편집 구간 선택');choice.dataset.timingSelect='';fields.append(choice);
 const protect=el('fieldset');protect.className='vw-tuning-fields vw-pronunciation-timing';protect.append(el('legend','발음 보호 · 길이 편집'));
 const head=field('첫소리 보호 (ms)','protect-head',30,30000,.1,protect),tail=field('받침·끝소리 보호 (ms)','protect-tail',30,30000,.1,protect);
 const protectLabel=el('span','양끝의 원래 길이를 유지하고 가운데만 늘리거나 줄입니다.');
 const protectSet=el('button','보호 길이 적용'),protectAuto=el('button','자동 보호로 되돌리기');
 for(const [b,id] of [[protectSet,'protect-set'],[protectAuto,'protect-auto']]){b.type='button';b.dataset.timingAction=id;}
 protectSet.onclick=()=>change(()=>history.value.map((s,j)=>j!==selected?s:{...s,protectHead:Math.round(head.valueAsNumber*pcm.rate/1000),protectTail:Math.round(tail.valueAsNumber*pcm.rate/1000)}));
 protectAuto.onclick=()=>change(()=>history.value.map(({protectHead,protectTail,...s},j)=>j!==selected?{...s,...(protectHead===undefined?{}:{protectHead,protectTail})}:s));
 const recommend=el('button','모음 보호 범위 추천'),lateSplit=el('button','모음 후반 분할');
 for(const [b,id] of [[recommend,'protect-suggest'],[lateSplit,'vowel-split']]){b.type='button';b.dataset.timingAction=id;}
 const evidence=el('output');evidence.dataset.timingProtectEvidence='';evidence.setAttribute('role','status');
 const restLabel=el('label','호흡·쉼표 음원 보호 '),restGuard=el('input');restGuard.type='checkbox';restGuard.checked=true;restGuard.dataset.timingRestGuard='';restLabel.append(restGuard);
 recommend.onclick=()=>{if(!canEdit())return;try{const r=suggestedTimingAnchors(sourceAnalysis(),source.plan,history.value,selected);
  evidence.dataset.state=r.status;evidence.textContent=r.status==='review'?r.lyric+' · '+r.reason:r.reason;
  if(r.status==='review'){head.value=(r.protectHead/pcm.rate*1000).toFixed(3);tail.value=(r.protectTail/pcm.rate*1000).toFixed(3);}
 }catch(e){evidence.dataset.state='unknown';evidence.textContent=e.message;}};
 lateSplit.onclick=()=>change(()=>splitProtectedVowel(sourceAnalysis(),source.plan,history.value,selected));
 protect.append(protectSet,protectAuto,protectLabel,recommend,lateSplit,evidence,restLabel);
 const canvas=el('canvas');canvas.dataset.timingCanvas='';canvas.setAttribute('role','img');canvas.setAttribute('aria-label','원본과 편집 구간 타임라인');
 const zoom=el('select');zoom.setAttribute('aria-label','시간 편집 보기 범위');for(const [v,l] of [[0,'전체'],[10,'10초'],[4,'4초'],[1,'1초']])zoom.add(new Option(l,String(v)));fields.append(zoom);
 const pan=el('input');pan.type='range';pan.min='0';pan.step='.01';pan.value='0';pan.setAttribute('aria-label','시간 편집 보기 시작');fields.append(pan);
 const status=el('p','실제 보컬을 분석하세요.');status.dataset.timingStatus='';status.setAttribute('role','status');
 const help=el('p','상단: 원본 시간 · 하단: 편집 시간. 구간 중앙을 좌우로 이동, 양쪽 가장자리를 드래그해 길이 변경. 편집 구간은 겹칠 수 없으며 전체 WAV 길이는 유지합니다. 자동 보호는 양끝 최대 40ms이며 직접 조절할 수 있습니다. 음소 경계를 자동으로 찾지는 않습니다. 이동 대상의 쉼표 음원은 덮어쓸 수 있습니다.');help.className='vw-analysis-legend';
 box.append(title,toolbar,fields,protect,canvas,status,help);host.append(box);
 let source=null,pcm=null,history=null,base=null,output=null,selected=0,revision=0,editRevision=0,pending=false,outputTask=null,gesture=null,ctx=null,node=null,prepared=null,playTicket=0,clock=null,raf=0;
 const sameBase=()=>base&&getBase()?.bytes===base.bytes;
 const valid=()=>!!output&&output.revision===revision&&sameBase();
 const hasChanged=()=>!!history&&history.value.some(s=>s.at!==s.start||s.length!==s.end-s.start);
 const latest=()=>valid()?output:hasChanged()?null:sameBase()?base:null;
 const canEdit=()=>!!history&&(deferRender()||!!base&&sameBase())&&!pending&&!locked()&&available();
 const canPrepareOutput=()=>deferRender()&&!!source&&!!history&&available()&&hasChanged()&&(!!getBase()||canPrepareBase());
 function stopAudio(){playTicket++;cancelAnimationFrame(raf);clock=null;onClock(null);if(node){const n=node;node=null;try{n.stop();}catch{}n.disconnect();}delete box.dataset.timingPlaying;}
 function invalidate(){revision++;output=null;onOutput(null);prepared=null;stopAudio();delete box.dataset.timingSha;box.dataset.timingState='stale';}
 function clear(){editRevision++;invalidate();source=pcm=history=base=null;selected=0;gesture=null;box.hidden=true;box.dataset.timingState='empty';sync();}
 function bind(s){clear();restGuard.checked=true;try{source=s;pcm=readPcmWav(s.bytes);history=createTimingHistory(s.plan,pcm.rate,pcm.frames);base=getBase();loopStart.value='0';loopEnd.value=String(Math.min(10,pcm.seconds));zoom.value='0';pan.value='0';box.hidden=!available();box.dataset.timingState='original';status.textContent='시간 편집 준비 · 원본 WAV 유지';updateChoice();updateFields();sync();paint();}catch(e){box.hidden=false;status.textContent=e.message;}}
 function updateChoice(){if(!history)return;const a=history.value;selected=clamp(selected,0,a.length-1);choice.replaceChildren();for(const [i,s] of a.entries())choice.add(new Option((i+1)+' · '+(s.start/pcm.rate).toFixed(2)+'–'+(s.end/pcm.rate).toFixed(2)+'s',String(i)));choice.value=String(selected);}
 function updateFields(){evidence.textContent='';delete evidence.dataset.state;const s=history?.value[selected];if(s){at.value=(s.at/pcm.rate).toFixed(3);length.value=(s.length/pcm.rate).toFixed(3);const [h,t]=timingAnchors(s,pcm.rate);head.value=(Math.max(h/pcm.rate*1000,30)).toFixed(1);tail.value=(Math.max(t/pcm.rate*1000,30)).toFixed(1);}}
 function sync(){
  if(source&&history){const current=getBase();if(current?.bytes!==base?.bytes){invalidate();base=current;status.textContent=base?'피치 편집 입력이 갱신되었습니다. 시간 편집을 다시 처리하세요.':'피치 편집 결과가 준비되면 시간 편집을 처리할 수 있습니다.';paint();}box.hidden=!available();}
  const edit=canEdit(),s=history?.value[selected],manual=!!s&&Object.hasOwn(s,'protectHead'),canProtect=edit&&!!s&&Math.min(s.length,s.end-s.start)>=Math.round(pcm.rate*.08)+2*Math.round(pcm.rate*.03);for(const i of [head,tail,protectSet])i.disabled=!canProtect;protectAuto.disabled=!edit||!manual;recommend.hidden=lateSplit.hidden=restLabel.hidden=!deferRender();recommend.disabled=lateSplit.disabled=!canProtect||!sourceAnalysis();restGuard.disabled=!edit;for(const b of [split,merge,reset])b.disabled=!edit;const needPitch=!base&&canPrepareBase();apply.textContent=deferRender()?'시간 편집 실시간 미리듣기':needPitch?'시간 편집용 피치 WAV 준비':'현재 시간 편집 처리';apply.disabled=deferRender()?(!source||pending||locked()):!edit&&(!needPitch||pending||locked()||!available());
  undo.disabled=canUseHistory?!canUseHistory('undo'):!canStep('undo');redo.disabled=canUseHistory?!canUseHistory('redo'):!canStep('redo');for(const i of [at,length,splitAt,choice])i.disabled=!edit;
  original.disabled=!source||pending||locked();tuned.disabled=(!valid()&&!deferRender())||!source||pending||locked();save.disabled=(!valid()&&!canPrepareOutput())||pending||locked();stop.disabled=!node&&!preparedPlaying();
 }
 function finishEdit(){editRevision++;if(deferRender()){onPreparedStop();invalidate();box.dataset.timingState=hasChanged()?'dirty':'original';status.textContent=hasChanged()?'시간 편집값 확정 · 저장용 WAV는 요청 시 처리합니다.':'시간 편집 없음 · 피치 편집 상태 유지';sync();paint();onOutputState();return;}void process();}
 function checkRest(v){if(deferRender()&&restGuard.checked&&sourceAnalysis()&&occupiedRestConflicts(sourceAnalysis(),source.plan,history.value,v).length)throw Error('이동 또는 길이 변경이 쉼표의 실제 음원을 덮습니다. 호흡 구간을 확인하세요.');}
 function change(fn){if(!canEdit())return;try{const v=fn();checkRest(v);if(history.commit(v)){onCommit();updateChoice();updateFields();finishEdit();}}catch(e){status.textContent=e.message;updateFields();paint();}}
 function canStep(dir){return canEdit()&&(dir==='undo'?history.canUndo:dir==='redo'&&history.canRedo);}
 function step(dir){if(!canStep(dir)||!history[dir]())return false;updateChoice();updateFields();finishEdit();return true;}
 function setSelected(i,notify=true){selected=i;choice.value=String(i);updateFields();if(notify&&pcm)onSelect(history.value[i]?.start/pcm.rate);sync();paint();}
 choice.onchange=()=>setSelected(Number(choice.value));
 for(const i of [at,length])i.onchange=()=>change(()=>history.value.map((s,j)=>j===selected?{...s,at:Math.round(Number(at.value)*pcm.rate),length:Math.round(Number(length.value)*pcm.rate)}:s));
 function view(){const span=Math.min(pcm.seconds,Number(zoom.value)||pcm.seconds);return {span,start:clamp(Number(pan.value),0,Math.max(0,pcm.seconds-span))};}
 function updatePan(){if(!pcm)return;pan.max=String(Math.max(0,pcm.seconds-view().span));pan.value=String(clamp(Number(pan.value),0,Number(pan.max)));pan.disabled=Number(pan.max)===0;}
 zoom.onchange=()=>{updatePan();paint();onView(zoom.value,Number(pan.value));};pan.oninput=()=>{paint();onView(zoom.value,Number(pan.value));};
 function paint(){
  if(!pcm||!history||box.hidden)return;
  const w=Math.max(280,canvas.clientWidth),h=156,dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);const c=canvas.getContext('2d');if(!c)return;c.scale(dpr,dpr);
  const {span,start}=view(),left=48,right=w-8,x=t=>left+(t/pcm.rate-start)/span*(right-left);
  c.fillStyle='#fafaf5';c.fillRect(0,0,w,h);c.font='11px system-ui';c.fillStyle='#52665b';c.fillText('원본',5,39);c.fillText('편집',5,96);
  c.save();c.beginPath();c.rect(left,0,right-left,h);c.clip();
  c.fillStyle='#e8ece4';c.fillRect(left,18,right-left,42);c.fillRect(left,75,right-left,42);
  const step=span<=1?.2:span<=4?1:span<=10?2:Math.ceil(span/5);
  for(let t=Math.ceil(start/step)*step;t<start+span;t+=step){const xx=x(t*pcm.rate);c.strokeStyle='#cbd6c8';c.beginPath();c.moveTo(xx,15);c.lineTo(xx,119);c.stroke();c.fillStyle='#52665b';c.fillText(t.toFixed(step<1?1:0)+'s',xx+3,12);}
  for(const [i,s] of history.value.entries()){
   const a=x(s.start),b=x(s.end),q=gesture?.index===i?gesture.preview:s,d=x(q.at),e=x(q.at+q.length);
   c.fillStyle='#b7cbb3';c.fillRect(a,25,Math.max(1,b-a),27);
   c.fillStyle=i===selected?'#b0d18f':'#c9dbc2';c.fillRect(d,82,Math.max(1,e-d),27);c.strokeStyle=i===selected?'#926833':'#819b7f';c.strokeRect(d,82,Math.max(1,e-d),27);
   if(Object.hasOwn(s,'protectHead')){
    c.fillStyle='#94632d';c.fillRect(a,47,Math.max(1,x(s.start+s.protectHead)-a),4);const tailX=x(s.end-s.protectTail);c.fillRect(tailX,47,Math.max(1,b-tailX),4);
    if(q.length>s.protectHead+s.protectTail){c.fillRect(d,104,Math.max(1,x(q.at+s.protectHead)-d),4);const t=x(q.at+q.length-s.protectTail);c.fillRect(t,104,Math.max(1,e-t),4);}
   }
   c.fillStyle='#365841';if(e-d>22){c.fillText(String(i+1),d+5,99);c.fillRect(d+1,84,4,23);c.fillRect(e-5,84,4,23);}
  }
  const preview=valid()?readPcmWav(output.bytes):base?readPcmWav(base.bytes):pcm,mid=137;c.strokeStyle='#62896a';
  // Real PCM envelope sampled at a bounded number of points per display pixel.
  for(let i=0;i<right-left;i++){const a=Math.max(0,Math.floor((start+span*i/(right-left))*pcm.rate)),b=Math.min(preview.frames,Math.ceil((start+span*(i+1)/(right-left))*pcm.rate));let lo=0,hi=0;for(let j=a;j<b;j+=Math.max(1,Math.floor((b-a)/32))){const v=preview.sample(j);lo=Math.min(lo,v);hi=Math.max(hi,v);}c.beginPath();c.moveTo(left+i,mid-hi*15);c.lineTo(left+i,mid-lo*15);c.stroke();}
  c.restore();box.dataset.timingSegments=String(history.value.length);
 }
 function point(e){const r=canvas.getBoundingClientRect(),w=Math.max(280,canvas.clientWidth),v=view(),x=(e.clientX-r.left)*w/r.width;return {frame:Math.round((v.start+(x-48)/(w-56)*v.span)*pcm.rate),y:(e.clientY-r.top)*156/r.height,edge:Math.max(1,Math.round(7*v.span*pcm.rate/(w-56)))};}
 canvas.addEventListener('pointerdown',e=>{if(e.button!==0||!canEdit())return;const p=point(e);if(p.y<75||p.y>117)return;const i=history.value.findIndex(s=>p.frame>=s.at-p.edge&&p.frame<=s.at+s.length+p.edge);if(i<0)return;setSelected(i);const s=history.value[i],mode=Math.abs(p.frame-s.at)<=p.edge?'left':Math.abs(p.frame-s.at-s.length)<=p.edge?'right':'move';gesture={id:e.pointerId,index:i,frame:p.frame,original:s,preview:s,mode};canvas.setPointerCapture(e.pointerId);e.preventDefault();});
 canvas.addEventListener('pointermove',e=>{if(!gesture||e.pointerId!==gesture.id)return;const p=point(e),s=gesture.original,delta=Math.round((p.frame-gesture.frame)/(e.altKey?1:pcm.rate/100))*(e.altKey?1:pcm.rate/100),d=Math.round(delta);gesture.preview=gesture.mode==='move'?{...s,at:s.at+d}:gesture.mode==='left'?{...s,at:s.at+d,length:s.length-d}:{...s,length:s.length+d};paint();});
 canvas.addEventListener('pointerup',e=>{const g=gesture;if(!g||g.id!==e.pointerId)return;gesture=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);change(()=>history.value.map((s,i)=>i===g.index?g.preview:s));paint();});
 for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{if(gesture){gesture=null;paint();}});
 async function prepareOutput(){
  if(valid())return output;
  if(!canPrepareOutput())return null;
  if(outputTask)return outputTask;
  const captured=source,stamp=editRevision;
  const task=(async()=>{
   const resolved=getBase()||await prepareBase();
   if(!resolved||source!==captured||editRevision!==stamp)return null;
   sync();
   if(!sameBase())return null;
   await process(true);
   return source===captured&&editRevision===stamp&&valid()?output:null;
  })();
  outputTask=task;try{return await task;}finally{if(outputTask===task)outputTask=null;}
 }
 async function process(explicit=false){
  if(explicit?(!history||!base||!sameBase()||pending||!available()):!canEdit())return;
  const captured=base,segments=history.value;invalidate();const stamp=revision;pending=true;box.dataset.timingState='processing';status.textContent='변경 구간만 처리하는 중…';if(!explicit)setLock(true);sync();paint();
  try{
   const sha=await sha256(captured.bytes),body=timingBody(captured.bytes,sha,source.plan,segments),before=performance.now();
   const r=await request('/timing',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body});if(!r.ok)throw Error('시간 편집 실패 ('+r.status+')');
   const declared=Number(r.headers.get('content-length')||0);if(declared>120*1024*1024)throw Error('WAV 크기 한도');
   const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.byteLength>120*1024*1024)throw Error('WAV 크기 한도');const out=readPcmWav(bytes);
   if(out.rate!==pcm.rate||out.frames!==pcm.frames||out.channels!==1||out.bits!==16||out.format!==1)throw Error('시간 편집 출력 형식 오류');
   const hash=await sha256(bytes);
   if(stamp!==revision||captured!==base||!sameBase())return;
   const ar=await request('/analyze',{method:'POST',headers:{'Content-Type':'audio/wav'},body:bytes});if(!ar.ok)throw Error('최종 출력 분석 실패');const observed=validateAnalysis(await ar.json());if(observed.sourceSha256!==hash||observed.samples!==out.frames||observed.rate!==out.rate)throw Error('최종 출력 분석 불일치');
   if(stamp!==revision||captured!==base||!sameBase())return;
   output={bytes,revision:stamp,hash,observed};onOutput(observed);box.dataset.timingSha=hash;box.dataset.timingState='ready';box.dataset.timingHits=r.headers.get('X-JWOO-Timing-Hits')||'0';box.dataset.timingMisses=r.headers.get('X-JWOO-Timing-Misses')||'0';box.dataset.timingMs=String(Math.round(performance.now()-before));
   status.textContent='시간 편집 완료 · 캐시 '+box.dataset.timingHits+' / 신규 처리 '+box.dataset.timingMisses+' · AI 재생성 없음';
  }catch(e){if(stamp===revision){box.dataset.timingState='error';status.textContent=e.message;}}
  finally{pending=false;if(!explicit)setLock(false);sync();paint();onOutputState();}
 }
 function previewEdited(){if(!source||locked())return;const range={start:Number(loopStart.value),end:Number(loopEnd.value)};if(preparedPlaying()){onPreparedStop();sync();return;}if(!onPreparedListen({range,loop:loop.checked}))status.textContent='실시간 시간 편집 재생을 시작할 수 없습니다.';}
 async function play(edited,useLatest=false,from=null,shared=null){
  if(!source||pending||locked()||edited&&!(useLatest?latest():valid()))return;
  try{
   const begin=performance.now();
   const w=shared?studioPlaybackWindow({duration:pcm.seconds,cursor:from,loop:shared.loop,start:shared.range?.start??Number(loopStart.value),end:shared.range?.end??Number(loopEnd.value),audition:!!shared.range}):null;
   const a=w?(w.loop||shared.range?w.start:w.from):(from===null?Number(loopStart.value):from),b=w?w.end:Number(loopEnd.value),initial=w?w.from:a,repeat=w?w.loop:loop.checked;
   if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b>pcm.seconds+.000001||b-a<.05||(!w&&b-a>30))throw Error('미리 듣기 구간은 0.05–30초입니다.');
   const captured=edited?(useLatest?latest():output):source,bytes=captured.bytes;
   stopAudio();const playStamp=playTicket;pauseOther?.();if(!ctx||ctx.state==='closed')ctx=new (window.AudioContext||window.webkitAudioContext)();
   if(ctx.state==='suspended')await ctx.resume();
   if(playStamp!==playTicket||!source||(!edited&&source!==captured)||edited&&(useLatest?latest()!==captured:!valid()||output!==captured))return;
   const p=readPcmWav(bytes),pcmWindow=studioBufferWindow({frames:p.frames,rate:p.rate,start:a,end:b,shared:!!shared});
   const reused=!!prepared&&prepared.bytes===bytes&&prepared.ctx===ctx&&prepared.first===pcmWindow.first&&prepared.last===pcmWindow.last;
   if(!reused){const buffer=ctx.createBuffer(1,pcmWindow.last-pcmWindow.first,p.rate),channel=buffer.getChannelData(0);for(let i=0;i<channel.length;i++)channel[i]=p.sample(pcmWindow.first+i);prepared={bytes,ctx,first:pcmWindow.first,last:pcmWindow.last,buffer};}
   box.dataset.timingBufferReused=String(reused);
   const n=ctx.createBufferSource();n.buffer=prepared.buffer;n.loop=repeat;n.loopStart=pcmWindow.offset;n.loopEnd=Math.min(n.buffer.duration,pcmWindow.offset+pcmWindow.duration);n.connect(ctx.destination);node=n;
   n.onended=()=>{if(node===n){node=null;n.disconnect();cancelAnimationFrame(raf);clock=null;onClock(b);delete box.dataset.timingPlaying;sync();}};
   const startClock=ctx.currentTime+.02;clock={startClock,from:initial,to:b,loop:n.loop,loopStart:a};const offset=Math.max(0,Math.min(n.loopEnd,pcmWindow.offset+initial-a));if(repeat)n.start(startClock,offset);else n.start(startClock,offset,Math.max(0,n.loopEnd-offset));box.dataset.timingStart=String(initial);box.dataset.timingLoopStart=String(a);const tick=()=>{if(node!==n||!clock)return;onClock(studioClockPosition({...clock,now:ctx.currentTime}));raf=requestAnimationFrame(tick);};tick();box.dataset.timingPlaying=edited?'edited':'original';box.dataset.timingLoop=String(n.loop);box.dataset.timingScheduleMs=String(Math.round(performance.now()-begin));sync();
  }catch(e){status.textContent=e.message;stopAudio();sync();}
 }
 const ro=new ResizeObserver(()=>{updatePan();paint();});ro.observe(canvas);
 sync();return {bind,clear,sync,snapshot:()=>history?{history:history.snapshot(),output:valid()?{bytes:output.bytes,observed:output.observed}:null,loop:{start:Number(loopStart.value),end:Number(loopEnd.value),loop:loop.checked}}:null,restore(x){if(!history)throw Error('시간 분석 필요');base=getBase();history.restore(x.history);editRevision++;if(deferRender()&&hasChanged()&&!x.output){box.dataset.timingState='dirty';status.textContent='시간 편집 이력 복원 · 저장 요청 시 처리';}loopStart.value=String(x.loop.start);loopEnd.value=String(x.loop.end);loop.checked=x.loop.loop;updateChoice();updateFields();if(x.output){output={revision:++revision,bytes:x.output.bytes,hash:x.output.observed.sourceSha256,observed:x.output.observed};box.dataset.timingSha=output.hash;box.dataset.timingState='ready';status.textContent='저장된 시간 편집 복원';onOutput(output.observed);}sync();paint();},pause:()=>{stopAudio();sync();},hasEdits:()=>!!history&&(history.canUndo||history.canRedo),paint,view:(z,p)=>{if(!pcm)return;let o=Array.from(zoom.options).find(n=>n.value===String(z));if(!o){o=new Option(Number(z).toFixed(2)+'초',String(z));o.dataset.continuous='true';zoom.add(o);}zoom.value=String(z);for(const n of Array.from(zoom.options))if(n.dataset.continuous==='true'&&n!==o)n.remove();updatePan();pan.value=String(clamp(p,0,Number(pan.max)));paint();},selectSource:sec=>{if(!history||!pcm)return;const i=history.value.findIndex(s=>sec*pcm.rate>=s.start&&sec*pcm.rate<s.end);if(i>=0)setSelected(i,false);},segments:()=>history?.value||[],rate:()=>pcm?.rate||0,editRegion:(index,kind,delta)=>{if(!canEdit())return;change(()=>history.value.map((s,i)=>i!==index?s:kind==='move'?{...s,at:s.at+delta}:kind==='left'?{...s,at:s.at+delta,length:s.length-delta}:{...s,length:s.length+delta}));},editGroup:(indices,kind,delta)=>{if(!canEdit())return false;try{const next=groupTimingEdit(history.value,source.plan,pcm.rate,pcm.frames,indices,kind,delta);checkRest(next);if(!history.commit(next))return false;onCommit();updateChoice();updateFields();finishEdit();return true;}catch(e){status.textContent=e.message;paint();return false;}},playLatest:(edited,from=null,shared=null)=>play(edited,true,from,shared),playing:()=>!!node,playingVariant:()=>node?box.dataset.timingPlaying==='edited':null,latest,valid,canEdit,canStep,canPrepareOutput,prepareOutput,hasChanged,viewRevision:()=>editRevision,output:()=>valid()?output:null,selected:()=>selected,undo:()=>step('undo'),redo:()=>step('redo'),setLoop:(a,b,enabled)=>{if(!pcm)return;loopStart.value=String(a);loopEnd.value=String(b);loop.checked=enabled;},loopRange:()=>({start:Number(loopStart.value),end:Number(loopEnd.value),loop:loop.checked})};
}
