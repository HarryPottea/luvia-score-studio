import {validateAnalysis,mapAnalysisToScore,midiFromHz,scoreTimeMap} from './vocal-analysis.js';
import {sha256} from './vocal-project.js';
import {mountTuningControls} from './vocal-tuning-panel.js';
import {mountTimingPanel} from './vocal-timing-panel.js';
const make=(tag,text)=>{const x=document.createElement(tag);if(text)x.textContent=text;return x;};
const noteName=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((m%12)+12)%12]+(Math.floor(m/12)-1);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function mountAudioAnalysis({host,getResult,request,locked,available,selectNote,tuningAvailable=()=>false,timingAvailable=()=>false,setLock=()=>{},saveTuned=()=>{},pauseOther=()=>{}}){
 const box=make('section');box.className='vw-analysis';box.dataset.analysisPanel='';
 const head=make('div');head.className='vw-analysis-head';
 const title=make('h3','TUNING / 실제 가창 분석'),run=make('button','음원 분석');run.type='button';run.dataset.analysisRun='';
 head.append(title,run);
 const status=make('p','보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.');status.dataset.analysisStatus='';status.setAttribute('role','status');
 const tools=make('div');tools.className='vw-analysis-tools';tools.hidden=true;
 const zoom=make('select');zoom.setAttribute('aria-label','실제 음원 보기 범위');for(const [v,t] of [[0,'전체 음원'],[10,'10초'],[4,'4초'],[1,'1초']])zoom.add(new Option(t,String(v)));
 const pan=make('input');pan.type='range';pan.min='0';pan.step='.01';pan.value='0';pan.setAttribute('aria-label','실제 음원 보기 시작 시간');
 const note=make('select');note.dataset.analysisNote='';note.setAttribute('aria-label','분석 음표 선택');
 tools.append(zoom,pan,note);
 const canvas=make('canvas');canvas.dataset.analysisCanvas='';canvas.setAttribute('role','img');canvas.setAttribute('aria-label','악보 기준 음표, 관측 피치 곡선 및 실제 WAV 파형');canvas.hidden=true;
 const detail=make('p');detail.dataset.analysisDetail='';detail.className='vw-analysis-detail';
 const legend=make('p','녹색 = 원본 F0 · 갈색 = 튜닝 목표 · 파란색 = 실제 튜닝 출력 F0 · 점선 = 악보 범위 · 하단 = 원본 PCM 파형. 무성음은 피치 곡선을 연결하지 않습니다. 음표 경계는 악보 구간 안의 유성음 관측값이며 정확한 음소 경계가 아닙니다.');legend.className='vw-analysis-legend';
 box.append(head,status,tools,canvas,detail,legend);host.append(box);
 let ticket=0,source=null,analysis=null,mapping=null,time=null,pending=false,selected=0,minMidi=48,maxMidi=72,tuning=null,timing=null;
 function reset(){timing?.clear();tuning?.clear();ticket++;source=null;analysis=null;mapping=null;time=null;pending=false;selected=0;canvas.hidden=tools.hidden=true;detail.textContent='';box.dataset.analysisState='empty';status.textContent='보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.';}
 function sync(){
  const current=getResult();
  if(source&&source!==current)reset();
  run.disabled=pending||locked()||!current||!available()||!!tuning?.hasEdits()||!!timing?.hasEdits();tuning?.sync();timing?.sync();
  if(!current&&!pending)status.textContent='보컬 WAV를 생성하면 실제 음원을 분석할 수 있습니다.';
  else if(current&&!available()&&!analysis&&!pending)status.textContent='실제 음원 분석을 지원하는 5.4 개발 엔진이 필요합니다.';
 }
 function range(){const duration=Math.max(mapping.duration,mapping.scoreDuration),span=Number(zoom.value)||duration;return {span:Math.min(span,duration),duration};}
 function updatePan(){if(!mapping)return;const {span,duration}=range();pan.max=String(Math.max(0,duration-span));pan.value=String(clamp(Number(pan.value),0,Number(pan.max)));pan.disabled=Number(pan.max)===0;}
 function details(){
  const n=mapping?.notes[selected];if(!n)return;
  const observed=n.centerCents===null?'미검출':(n.centerCents/100).toFixed(2)+' MIDI / '+(n.deviationCents>=0?'+':'')+n.deviationCents.toFixed(1)+' cents';
  detail.textContent=(n.index+1)+'번 '+n.lyric+' · 악보 '+noteName(n.tone)+' · 실제 '+observed+' · 유성음 '+Math.round(n.voicedCoverage*100)+'% · '+(n.voicedStart===null?'유성음 경계 없음':n.voicedStart.toFixed(2)+'–'+n.voicedEnd.toFixed(2)+'초')+' · Drift '+(n.driftCents===null?'—':n.driftCents.toFixed(1)+' ct')+' · 변동 RMS '+(n.modulationRmsCents===null?'—':n.modulationRmsCents.toFixed(1)+' ct')+' · '+({observed:'관측',uncertain:'불확실',unvoiced:'무성음/미검출'}[n.quality]);
 }
 function paint(){
  if(!analysis||!mapping||canvas.hidden)return;
  const cssW=Math.max(280,canvas.clientWidth),cssH=320,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(cssW*dpr);canvas.height=Math.round(cssH*dpr);const c=canvas.getContext('2d');if(!c)return;c.scale(dpr,dpr);
  const left=48,right=cssW-8,top=22,bottom=238,waveMid=281,span=range().span,start=Number(pan.value),end=start+span;
  const x=s=>left+(s-start)/span*(right-left),y=m=>bottom-(m-minMidi)/(maxMidi-minMidi)*(bottom-top);
  c.fillStyle='#fafaf5';c.fillRect(0,0,cssW,cssH);c.font='10px system-ui';
  for(let m=minMidi;m<=maxMidi;m++){const yy=y(m);if([1,3,6,8,10].includes(m%12)){c.fillStyle='#e8ece4';c.fillRect(left,yy-(bottom-top)/(maxMidi-minMidi)/2,right-left,(bottom-top)/(maxMidi-minMidi));}c.strokeStyle='#dbe1d7';c.beginPath();c.moveTo(left,yy);c.lineTo(right,yy);c.stroke();if(m%12===0||maxMidi-minMidi<=24){c.fillStyle='#51655a';c.fillText(noteName(m),4,yy+3);}}
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  for(const n of mapping.notes){if(n.scoreEnd<=start||n.scoreStart>=end)continue;
   const xx=x(n.scoreStart),ww=Math.max(1,x(n.scoreEnd)-xx),yy=y(n.tone);
   c.setLineDash([3,3]);c.strokeStyle='#7a927e';c.strokeRect(xx,yy-6,ww,12);c.setLineDash([]);
   if(n.voicedStart!==null&&n.centerCents!==null){const a=x(n.voicedStart),b=x(n.voicedEnd),cy=y(n.centerCents/100),height=clamp(7+n.peak*23,8,30);
    c.fillStyle=n.index===selected?'#b4d499':n.quality==='observed'?'#c9dbc2':'#ded6ba';
    c.beginPath();c.roundRect(a,cy-height/2,Math.max(1,b-a),height,Math.min(5,Math.max(0,(b-a)/2)));c.fill();
    c.fillStyle='#365841';if(b-a>14)c.fillText(n.lyric,a+3,cy+3);}
  }
  const lo=Math.max(0,Math.floor(start*100)),hi=Math.min(analysis.frames.length,Math.ceil(end*100)+1);
  c.strokeStyle='#26774c';c.lineWidth=1.35;c.beginPath();let prev=false;
  for(let i=lo;i<hi;i++){const hz=analysis.frames[i][0];if(!hz){prev=false;continue;}const xx=x(i/100),yy=y(midiFromHz(hz));if(prev)c.lineTo(xx,yy);else c.moveTo(xx,yy);prev=true;}c.stroke();c.restore();
  c.fillStyle='#53645a';c.fillText('WAV',4,waveMid+3);c.fillText('초',5,12);
  c.strokeStyle='#a9b7a7';c.beginPath();c.moveTo(left,waveMid);c.lineTo(right,waveMid);c.stroke();
  c.strokeStyle='#63936c';c.lineWidth=1;
  // Aggregate true min/max per screen pixel (never replace with interpolated samples).
  for(let px=0;px<Math.ceil(right-left);px++){const i0=Math.max(0,Math.floor((start+span*px/(right-left))*100)),i1=Math.min(analysis.frames.length,Math.max(i0+1,Math.ceil((start+span*(px+1)/(right-left))*100)));if(i1<=i0)continue;let low=1,high=-1;for(let i=i0;i<i1;i++){low=Math.min(low,analysis.frames[i][1]);high=Math.max(high,analysis.frames[i][2]);}c.beginPath();c.moveTo(left+px,waveMid-high*30);c.lineTo(left+px,waveMid-low*30);c.stroke();}
  const step=span<=1?.2:span<=4?1:span<=10?2:Math.max(5,Math.ceil(span/6/5)*5);c.fillStyle='#52665b';
  for(let s=Math.ceil(start/step)*step;s<=end+1e-8;s+=step){c.fillText(s.toFixed(step<1?1:0),clamp(x(s),left,right-20),12);}
  tuning?.draw(c,{width:cssW,left,right,top,bottom,minMidi,maxMidi,span,start});
  box.dataset.analysisVoiced=String(analysis.frames.filter(r=>r[0]>0).length);box.dataset.analysisMapped=String(mapping.notes.length);
 }
 function show(a,plan){
  analysis=a;mapping=mapAnalysisToScore(a,plan);time=scoreTimeMap(plan);
  let lo=127,hi=0;for(const n of mapping.notes){lo=Math.min(lo,n.tone);hi=Math.max(hi,n.tone);}for(const r of a.frames){if(r[0]){const m=midiFromHz(r[0]);lo=Math.min(lo,m);hi=Math.max(hi,m);}}
  minMidi=Math.max(0,Math.floor(lo)-3);maxMidi=Math.min(127,Math.ceil(hi)+3);if(maxMidi-minMidi<12){minMidi=Math.max(0,minMidi-3);maxMidi=Math.min(127,maxMidi+3);}
  note.replaceChildren();for(const n of mapping.notes)note.add(new Option((n.index+1)+' · '+n.lyric+' / '+noteName(n.tone),String(n.index)));
  selected=0;note.value='0';zoom.value='0';pan.value='0';tools.hidden=canvas.hidden=false;updatePan();details();tuning?.bind(source,a,mapping);timing?.bind(source);paint();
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
 zoom.onchange=()=>{updatePan();paint();};pan.oninput=paint;
 note.onchange=()=>{selected=Number(note.value);if(tuningAvailable())tuning?.select(selected);else selectNote?.(selected);details();if(mapping){const n=mapping.notes[selected];pan.value=String(clamp(n.scoreStart-range().span/4,0,Number(pan.max)));paint();}};
 canvas.onclick=e=>{if(!mapping||tuningAvailable())return;const b=canvas.getBoundingClientRect(),s=Number(pan.value)+(e.clientX-b.left-48)/Math.max(1,b.width-56)*range().span;const n=mapping.notes.find(v=>s>=v.scoreStart&&s<v.scoreEnd);if(n){selected=n.index;note.value=String(selected);selectNote?.(selected);details();paint();}};
 tuning=mountTuningControls({host:box,canvas,request,available:tuningAvailable,locked,setLock,saveTuned,repaint:paint,geometry:()=>{if(!mapping||canvas.hidden)return null;const width=Math.max(280,canvas.clientWidth);return {width,left:48,right:width-8,top:22,bottom:238,minMidi,maxMidi,start:Number(pan.value),span:range().span};},onSelect:i=>{selected=i;note.value=String(i);selectNote?.(i);details();}});
 timing=mountTimingPanel({host:box,getBase:()=>tuning?.base(),request,available:timingAvailable,locked,setLock,saveTuned,pauseOther:()=>{tuning?.pause();pauseOther();}});
 const ro=new ResizeObserver(()=>paint());ro.observe(canvas);
 reset();sync();return {sync,clear:reset,close:()=>{tuning?.pause();timing?.pause();},pauseTiming:()=>timing?.pause()};
}
