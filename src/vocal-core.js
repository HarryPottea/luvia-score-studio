// J-WOO vocal project adapter. No score mutation or network access.
const all=(n,t)=>Array.from(n?.children||[]).filter(x=>x.localName===t);
const one=(n,t)=>all(n,t)[0];
const val=(n,t)=>one(n,t)?.textContent?.trim()||'';
const fail=m=>{throw new Error(m);};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const tick=q=>{const x=Math.round(q*480);if(Math.abs(x-q*480)>1e-5)fail('480 PPQ로 정확히 표현할 수 없는 리듬입니다.');return x;};
const pitchMap={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
export const STYLES=Object.freeze({neutral:{power:0,breath:0,expression:100,vibrato:0},musical:{power:45,breath:-15,expression:95,vibrato:35},soft:{power:-35,breath:35,expression:80,vibrato:25},sad:{power:-20,breath:25,expression:90,vibrato:45},strong:{power:65,breath:-30,expression:85,vibrato:25}});
export function vocalLanes(doc){
  return all(doc?.documentElement,'part').flatMap(p=>{
    const pairs=new Map();
    for(const m of all(p,'measure'))for(const n of all(m,'note')){
      if(one(n,'rest')||!one(n,'pitch'))continue;
      const voice=val(n,'voice')||'1',staff=val(n,'staff')||'1';
      pairs.set(JSON.stringify([voice,staff]),{partId:p.getAttribute('id'),voice,staff});
    }
    return [...pairs.values()];
  });
}
function parsePart(p,{lyricVerse,selected,voice,staff}){
  let div=0,beats=4,unit=4,absolute=0,active=new Map();
  const bars=[],notes=[],tempos=[],signatures=[];
  for(const [mi,m] of all(p,'measure').entries()){
    let cursor=0,extent=0,last=0;
    if(all(m,'barline').some(b=>one(b,'repeat')||one(b,'ending')))fail('반복·볼타는 실제 연주 순서로 펼친 악보를 사용해 주세요.');
    for(const e of m.children){
      const t=e.localName;
      if(t==='attributes'){
        if(one(e,'divisions')){div=Number(val(e,'divisions'));if(!int(div,1,65536))fail('divisions 오류');}
        if(one(e,'transpose')&&selected)fail('이조 악보는 실음 악보로 변환해 주세요.');
        const time=one(e,'time');
        if(time){
          if(cursor!==0||all(time,'beats').length!==1||all(time,'beat-type').length!==1)fail('복합 또는 마디 내부 박자는 지원하지 않습니다.');
          beats=Number(val(time,'beats'));unit=Number(val(time,'beat-type'));
          if(!int(beats,1,32)||![1,2,4,8,16,32].includes(unit))fail('지원하지 않는 박자입니다.');
          signatures.push({bar_position:mi,beat_per_bar:beats,beat_unit:unit});
        }
      }else if(t==='direction'){
        const sound=one(e,'sound');
        if(sound&&['dacapo','dalsegno','tocoda','fine','segno','coda'].some(a=>sound.hasAttribute(a)))fail('도돌이·다카포 등은 펼친 악보로 입력해 주세요.');
        const tempo=sound?.getAttribute('tempo');
        if(tempo!=null){
          const bpm=Number(tempo),off=Number(val(e,'offset')||0);
          if(!Number.isFinite(bpm)||bpm<20||bpm>400||!Number.isFinite(off)||(off!==0&&!div))fail('템포 정보 오류');
          const position=tick(absolute+cursor+(off?off/div:0));
          if(position<0)fail('음수 템포 위치');
          tempos.push({position,bpm});
        }else if(all(e,'direction-type').some(x=>one(x,'metronome')))fail('숫자 재생 템포(sound tempo)가 없는 메트로놈 표기는 먼저 명시해 주세요.');
      }else if(t==='backup'||t==='forward'){
        const d=Number(val(e,'duration'));
        if(!div||!int(d,1,1000000))fail('시간 이동 오류');
        cursor+=(t==='backup'?-1:1)*d/div;
        if(cursor<-.000001)fail('음수 시간 위치');
        extent=Math.max(extent,cursor);
      }else if(t==='note'){
        const lane=selected&&(val(e,'voice')||'1')===voice&&(val(e,'staff')||'1')===staff;
        if(one(e,'grace')){if(lane)fail('꾸밈음은 일반 음표로 풀어 주세요.');continue;}
        const dur=Number(val(e,'duration')),chord=!!one(e,'chord');
        if(!div||!int(dur,1,1000000))fail('음표 길이 오류');
        const start=chord?last:cursor;
        if(!chord){last=cursor;cursor+=dur/div;}
        extent=Math.max(extent,start+dur/div,cursor);
        if(!lane||one(e,'rest'))continue;
        if(one(e,'unpitched'))continue; // unpitched percussion cannot supply a vocal pitch
        const pch=one(e,'pitch'),step=val(pch,'step'),oct=Number(val(pch,'octave')),alt=Number(val(pch,'alter')||0);
        const tone=(oct+1)*12+pitchMap[step]+alt;
        if(!int(oct,0,9)||!int(alt,-2,2)||!int(tone,0,127))fail('지원하지 않는 음정입니다.');
        const position=tick(absolute+start),duration=tick(start+dur/div)-tick(start);
        const lyrics=all(e,'lyric').filter(x=>(x.getAttribute('number')||'1')===lyricVerse);
        if(lyrics.length>1||lyrics.some(x=>all(x,'text').length>1||one(x,'elision')))fail('복합 가사 표기를 한 음절씩 정리해 주세요.');
        const lyric=val(lyrics[0],'text');
        const ties=new Set(all(e,'tie').map(x=>x.getAttribute('type')));
        if(ties.has('stop')){
          const prev=active.get(tone);
          if(!prev||prev.position+prev.duration!==position||(lyric&&lyric!==prev.lyric))fail('붙임줄 연결을 확인해 주세요.');
          prev.duration+=duration;
          if(!ties.has('start'))active.delete(tone);
          continue;
        }
        if(active.has(tone))fail('닫히지 않은 붙임줄');
        const note={position,duration,tone,lyric:lyric||(one(lyrics[0],'extend')?'+':''),measure:mi};
        notes.push(note);if(ties.has('start'))active.set(tone,note);
      }
    }
    const nominal=beats*4/unit;
    if(extent>nominal+1e-6)fail((mi+1)+'마디의 박자 길이가 넘칩니다.');
    const implicit=m.getAttribute('implicit')==='yes'||(mi===0&&extent>0&&extent<nominal-1e-6);
    const length=implicit?extent:nominal;
    if(!(length>0))fail('빈 못갖춘마디');
    bars.push({start:tick(absolute),end:tick(absolute+length)});
    absolute+=length;
  }
  if(active.size)fail('끝까지 연결되지 않은 붙임줄입니다.');
  return {bars,notes,tempos,signatures};
}
export function buildVocalPlan(doc,{partId,voice='1',staff='1',lyricVerse='1',defaultBpm=120,startMeasure=1,endMeasure=null,chordMode='lyric-high',missingLyric='silence',tempoScale=100}={}){
  if(doc?.documentElement?.localName!=='score-partwise')fail('MusicXML 악보를 먼저 열어 주세요.');
  if(!Number.isFinite(defaultBpm)||defaultBpm<20||defaultBpm>400)fail('기본 BPM을 확인해 주세요.');
  const parts=all(doc.documentElement,'part'),p=parts.find(x=>x.getAttribute('id')===partId);
  if(!p||parts.length>24||all(p,'measure').length>400)fail('파트 또는 마디 수를 확인해 주세요.');
  const parsed=parts.map(x=>parsePart(x,{selected:x===p,voice,staff,lyricVerse})),target=parsed[parts.indexOf(p)];
  // Reject inconsistent global time maps instead of guessing alignment.
  for(const a of parsed)if(a.bars.length!==target.bars.length||a.bars.some((v,i)=>v.start!==target.bars[i].start||v.end!==target.bars[i].end))fail('파트별 마디 시간축이 다릅니다. 정렬된 멜로디 악보를 사용해 주세요.');
  const bars=target.bars;endMeasure=endMeasure??bars.length;
  if(!int(startMeasure,1,bars.length)||!int(endMeasure,startMeasure,bars.length))fail('생성 마디 범위를 확인하세요.');
  const left=bars[startMeasure-1].start,right=bars[endMeasure-1].end;
  if(!['lyric-high','highest','lowest','strict'].includes(chordMode)||!['silence','ah'].includes(missingLyric))fail('가창 음표 선택 설정 오류');
  const notes=target.notes.filter(n=>n.position<right&&n.position+n.duration>left).sort((a,b)=>a.position-b.position||a.tone-b.tone);
  if(notes.length>18000)fail('음표 수 초과');
  // Select one pitch per onset. Never rewrite the input MusicXML or move a note.
  const groups=new Map();
  for(const n of notes){if(!groups.has(n.position))groups.set(n.position,[]);groups.get(n.position).push(n);}
  let skipped=0,filled=0,chords=0,sharedLyrics=0;
  const selected=[];
  for(const group of groups.values()){
    if(group.length>1){
      chords++;
      if(chordMode==='strict')fail((group[0].measure+1)+'마디에 화음이 있습니다. 화음에서 가창할 음을 선택하세요.');
    }
    const sung=group.filter(n=>n.lyric);
    const pool=chordMode==='lyric-high'&&sung.length?sung:group;
    const chosen=chordMode==='lowest'?pool[0]:pool.at(-1);
    let lyric=chosen.lyric;
    // A MusicXML chord often stores its lyric on only one note. Only transfer
    // an unambiguous shared lyric at the SAME onset, and only for selected pitch.
    if(!lyric&&group.length>1){
      const words=[...new Set(sung.map(n=>n.lyric))];
      if(words.length>1)fail((chosen.measure+1)+'마디 화음의 가사가 여러 개입니다. 가사 음표 우선 또는 별도 성부를 선택하세요.');
      if(words.length===1){lyric=words[0];sharedLyrics++;}
    }
    if(!lyric){
      if(missingLyric==='silence'){skipped++;continue;}
      lyric='아';filled++;
    }
    selected.push({...chosen,lyric});
  }
  if(!selected.length)fail('선택 구간에 가창할 가사가 없습니다. 다른 마디를 선택하거나 가사 없는 음표를 아로 부르도록 설정하세요.');
  if(selected.length>6000)fail('가창 음표 수 초과');
  if(selected.some(n=>n.position<left||n.position+n.duration>right))fail('붙임줄이 생성 범위 경계를 넘습니다. 연결된 마디까지 포함하세요.');
  const overlap=selected.find((n,i)=>i&&selected[i-1].position+selected[i-1].duration>n.position);
  if(overlap)fail((overlap.measure+1)+'마디에 시작 시점이 다른 가창 음표가 겹칩니다. 독립된 멜로디 성부를 선택하세요.');
  if(selected[0].lyric==='+'||selected.some((n,i)=>n.lyric==='+'&&(!i||selected[i-1].position+selected[i-1].duration!==n.position)))fail('연음은 앞 음절과 함께 생성해야 합니다.');
  const tm=new Map();
  for(const a of parsed)for(const t of a.tempos){if(tm.has(t.position)&&tm.get(t.position)!==t.bpm)fail('파트별 템포가 충돌합니다.');tm.set(t.position,t.bpm);}
  if(!tm.has(0))tm.set(0,defaultBpm);
  if(!Number.isFinite(tempoScale)||tempoScale<50||tempoScale>200)fail('템포 배율은 50~200%입니다.');
  const tempos=[...tm].sort((a,b)=>a[0]-b[0]).map(([position,bpm])=>({position,bpm:bpm*tempoScale/100}));
  if(tempos.some(t=>t.bpm<20||t.bpm>400))fail('배율 적용 후 템포는 20~400 BPM이어야 합니다.');
  const activeBpm=tempos.filter(t=>t.position<=left).at(-1).bpm;
  const rangeTempos=[{position:0,bpm:activeBpm},...tempos.filter(t=>t.position>left&&t.position<right).map(t=>({position:t.position-left,bpm:t.bpm}))];
  const plan={notes:selected.map(n=>({...n,position:n.position-left})),tempos:rangeTempos,duration:right-left,measures:bars.slice(startMeasure-1,endMeasure).map(b=>({start:b.start-left,end:b.end-left})),startMeasure,selection:{chordMode,missingLyric,skipped,filled,chords,sharedLyrics}};
  // Score-origin timeline remains independent of the render's range-local clock.
  plan.timeline={startTick:left,endTick:right,totalTicks:bars.at(-1).end,tempos:tempos.filter(t=>t.position<bars.at(-1).end)};
  validatePlan(plan);return plan;
}
export function secondsAt(plan,position){
  let s=0,prev=0,bpm=plan.tempos[0].bpm;
  for(const t of plan.tempos.slice(1)){if(t.position>=position)break;s+=(t.position-prev)*60/(480*bpm);prev=t.position;bpm=t.bpm;}
  return s+(position-prev)*60/(480*bpm);
}
export function validatePlan(p){
  if(!p||!int(p.duration,1,480*4000)||!Array.isArray(p.notes)||!p.notes.length||p.notes.length>6000||!Array.isArray(p.tempos)||!p.tempos.length||p.tempos.length>2000||p.tempos[0].position!==0)fail('잘못된 보컬 프로젝트');
  let end=0;
  for(const n of p.notes){
    if(!int(n.position,end,p.duration-1)||!int(n.duration,1,p.duration-n.position)||!int(n.tone,0,127)||typeof n.lyric!=='string'||n.lyric.length>80||!(/^[가-힣]+$/.test(n.lyric)||n.lyric==='+'))fail('한글 음절과 단선율 음표만 지원합니다.');
    if(n.lyric==='+'&&(!end||n.position!==end))fail('잘못된 연음');
    end=n.position+n.duration;
  }
  let pos=-1;for(const t of p.tempos){if(!int(t.position,pos+1,p.duration-1)||!Number.isFinite(t.bpm)||t.bpm<20||t.bpm>400)fail('잘못된 템포');pos=t.position;}
  if(secondsAt(p,p.duration)>600)fail('최대 10분까지 생성할 수 있습니다.');
  return p;
}
// Expression edits are part of the render plan, never the score source.
export const NOTE_CAPS=['pitch','vibrato','brec','tenc','pexp','dyn','phoneme-timing'];
const neutralVibrato={length:0,period:175,depth:25,in:10,out:10};
const bounded=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
export function validateNoteEdit(edit,n,model){
 if(!edit||typeof edit!=='object'||Array.isArray(edit)||Object.keys(edit).some(k=>!['lyric','pitch','vibrato','breath','power','expression','dynamics','onsetTicks'].includes(k)))fail('잘못된 음표 표현 편집');
 const caps=new Set(model?.expressions||[]);
 if(edit.onsetTicks!==undefined&&(!caps.has('phoneme-timing')||n.lyric==='+'||!int(edit.onsetTicks,-Math.min(60,Math.floor(n.duration/4)),Math.min(60,Math.floor(n.duration/4)))||n.position+edit.onsetTicks<0))fail('첫 음소 타이밍 미지원 또는 범위 오류');
 if(edit.dynamics!==undefined&&(!caps.has('dyn')||!int(edit.dynamics,-120,60)))fail('다이내믹 미지원 또는 범위 오류');
 if(edit.lyric!==undefined&&(n.lyric==='+'||typeof edit.lyric!=='string'||!/^[가-힣]{1,80}$/.test(edit.lyric)))fail('발음은 한글 가창 음절만 수정할 수 있습니다.');
 if(edit.pitch!==undefined){
  if(!caps.has('pitch')||!Array.isArray(edit.pitch)||edit.pitch.length<2||edit.pitch.length>16)fail('피치 곡선 미지원 또는 점 개수 오류');
  let last=-1;for(const p of edit.pitch){if(!p||!bounded(p.at,0,100)||p.at<=last||!bounded(p.cents,-200,200)||!['l','io'].includes(p.shape))fail('피치 곡선 위치 또는 음정 오류');last=p.at;}
  if(edit.pitch[0].at!==0||last!==100)fail('피치 곡선의 시작과 끝을 지정하세요.');
 }
 if(edit.vibrato!==undefined){
  const v=edit.vibrato;if(!caps.has('vibrato')||!v||Object.keys(v).some(k=>!Object.hasOwn(neutralVibrato,k))||!bounded(v.length,0,100)||!bounded(v.period,5,500)||!bounded(v.depth,5,200)||!bounded(v.in,0,100)||!bounded(v.out,0,100)||v.in+v.out>100)fail('비브라토 미지원 또는 값 오류');
 }
 for(const [k,c,min,max] of [['breath','brec',-100,100],['power','tenc',-100,100],['expression','pexp',0,100]])if(edit[k]!==undefined&&(!caps.has(c)||!int(edit[k],min,max)))fail('지원하지 않는 음표 표현: '+k);
 return edit;
}
// Geometry is an index-stable delta from the score note. It never enters the engine expression schema.
export function geometryNote(n,g){
 if(!g||typeof g!=='object'||Array.isArray(g)||Object.keys(g).length!==3||!['tone','position','duration'].every(k=>Object.hasOwn(g,k)&&Number.isSafeInteger(g[k]))||Math.abs(g.tone)>127||Math.abs(g.position)>1920000||Math.abs(g.duration)>1920000)fail('가창 음표 이동 값 오류');
 return {...n,tone:n.tone+g.tone,position:n.position+g.position,duration:n.duration+g.duration};
}
// Added notes are vocal-only source notes, not MusicXML changes. The
// augmented base is sorted before applying index-stable expression deltas.
export function augmentVocalPlan(plan,addedNotes=[]){
 validatePlan(plan);
 if(!Array.isArray(addedNotes)||addedNotes.length>512||plan.notes.length+addedNotes.length>6000)fail('추가 가창 음표 수 한도');
 if(!addedNotes.length)return plan;
 for(const n of addedNotes)if(!n||Object.keys(n).sort().join(',')!=='duration,lyric,position,tone'||!int(n.position,0,plan.duration-1)||!int(n.duration,1,plan.duration-n.position)||!int(n.tone,0,127)||typeof n.lyric!=='string'||!/^[가-힣]{1,80}$/.test(n.lyric))fail('추가 가창 음표 오류');
 const out={...plan,notes:[...plan.notes,...addedNotes].sort((a,b)=>a.position-b.position)};
 validatePlan(out);return out;
}
export function applyNoteEdits(plan,edits,model,addedNotes=[]){
 plan=augmentVocalPlan(plan,addedNotes);
 if(!Array.isArray(edits)||edits.length>6000)fail('음표 편집 수 오류');
 const map=new Map();
 for(const row of edits){if(!row||!int(row.index,0,plan.notes.length-1)||map.has(row.index)||!row.edit||typeof row.edit!=='object'||Array.isArray(row.edit))fail('중복 또는 잘못된 음표 편집');map.set(row.index,row.edit);}
 const out={...plan,notes:plan.notes.map((n,i)=>{if(!map.has(i))return {...n};const {geometry,...expression}=map.get(i);const edited=Object.hasOwn(map.get(i),'geometry')?geometryNote(n,geometry):{...n};validateNoteEdit(expression,edited,model);return Object.keys(expression).length?{...edited,edit:expression}:edited;})};
 validatePlan(out);return out;
}
export function buildUstx(plan,model,style){
  validatePlan(plan);
  if(!model||typeof model.id!=='string'||!model.id||model.id.length>300)fail('설치된 보컬을 선택하세요.');
  const supported=new Set(model.expressions||[]);
  for(const [key,min,max,exp] of [['power',-100,100,'tenc'],['breath',-100,100,'brec'],['expression',0,100,'pexp'],['vibrato',0,100,'vibrato']]){
    if(!int(style?.[key],min,max))fail('잘못된 표현 값');
    if(!supported.has(exp)&&style[key]!==({power:0,breath:0,expression:100,vibrato:0})[key])fail('선택한 보컬은 '+exp+' 표현을 지원하지 않습니다.');
  }
  for(const n of plan.notes)if(n.edit!==undefined)validateNoteEdit(n.edit,n,model);
  // OpenUtau curves use ticks. Generate step boundaries with a one-tick
  // transition, retaining the global preset outside edited notes.
  const curves=[];
  for(const [key,abbr,base,def] of [['power','tenc',style.power,0],['breath','brec',style.breath,0],['expression','pexp',style.expression,100],['dynamics','dyn',0,0]]){
   if(!supported.has(abbr))continue;
   const points=new Map([[0,base],[plan.duration,base]]);
   let used=base!==def;
   for(const n of plan.notes){const y=n.edit?.[key];if(y===undefined)continue;used=true;const end=n.position+n.duration;
    if(n.position>0&&!points.has(n.position-1))points.set(n.position-1,base);
    points.set(n.position,y);points.set(Math.max(n.position,end-1),y);points.set(end,base);
   }
   if(used){const pairs=[...points].sort((a,b)=>a[0]-b[0]);curves.push({abbr,xs:pairs.map(p=>p[0]),ys:pairs.map(p=>p[1])});}
  }
  const expressions={pexp:{name:'pitch expressiveness (curve)',abbr:'pexp',type:'Curve',min:0,max:100,default_value:100,is_flag:false}};
  const notes=plan.notes.map(n=>{
    const e=n.edit||{},pitch=e.pitch?{data:e.pitch.map(p=>({x:(secondsAt(plan,n.position+n.duration*p.at/100)-secondsAt(plan,n.position))*1000,y:p.cents/10,shape:p.shape})),snap_first:false}:{data:[{x:-40,y:0,shape:'io'},{x:40,y:0,shape:'io'}],snap_first:true};
    return {position:n.position,duration:n.duration,tone:n.tone,lyric:e.lyric??n.lyric,pitch,vibrato:{length:style.vibrato,period:175,depth:25,in:10,out:10,...e.vibrato,shift:0,drift:0,vol_link:0},phoneme_expressions:[],phoneme_overrides:e.onsetTicks?[{index:0,offset:e.onsetTicks}]:[]};
  });
  const phonemizer=model.phonemizer??'korean-legacy';
  if(!['korean-legacy','korean-g2p','diffsinger-dictionary'].includes(phonemizer))fail('지원하지 않는 한국어 음소 변환기');
  const track={singer:model.id,phonemizer:phonemizer==='diffsinger-dictionary'?'OpenUtau.Core.DiffSinger.DiffSingerPhonemizer':phonemizer==='korean-g2p'?'OpenUtau.Core.DiffSinger.DiffSingerKoreanG2PPhonemizer':'OpenUtau.Core.DiffSinger.DiffSingerKoreanPhonemizer',renderer_settings:{renderer:'DIFFSINGER'},track_name:'J-WOO Vocal',volume:0,pan:0,mute:false,solo:false};
  // YAML block header, JSON flow values (valid YAML). No wave parts or external paths.
  const obj={ustx_version:'0.6',name:'J-WOO Vocal Guide',expressions,time_signatures:[{bar_position:0,beat_per_bar:4,beat_unit:4}],tempos:plan.tempos.map(({position,bpm})=>({position,bpm})),tracks:[track],voice_parts:[{name:'Vocal',track_no:0,position:0,duration:plan.duration,notes,curves}],wave_parts:[]};
  return Object.entries(obj).map(([key,value])=>key+': '+JSON.stringify(value)).join('\n')+'\n';
}
