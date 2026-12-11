// Source-coordinate segments, integer PCM frames. Timing never modifies score or source.
import {scoreTimeMap} from './vocal-analysis.js';
export const TIMING_VERSION='signalsmith-timing-v1';
const fail=s=>{throw Error(s||'시간 편집 범위 오류');};
const integer=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
export function initialSegments(plan,rate,frames){
 const clock=scoreTimeMap(plan);if(!integer(rate,16000,96000)||!integer(frames,1,rate*610))fail();
 return plan.notes.map(n=>{const start=Math.round(clock.tickToSeconds(n.position)*rate),end=Math.round(clock.tickToSeconds(n.position+n.duration)*rate);if(!integer(start,0,frames-1)||!integer(end,start+1,frames))fail('음표가 원본 WAV 범위를 벗어났습니다.');return {start,end,at:start,length:end-start};});
}
function union(a){const out=[];for(const [s,e] of a){const last=out.at(-1);if(last&&s<last[1])fail('원본 구간 중복');if(last&&s===last[1])last[1]=e;else out.push([s,e]);}return out;}
export function timingGuard(s,rate){const n=s.end-s.start;return Math.min(Math.round(rate*.04),Math.floor(n/4),Math.floor(s.length/4));}
// Explicit anchors count un-stretched samples at each source edge.
export function timingAnchors(s,rate){
 const guard=timingGuard(s,rate);
 return Object.hasOwn(s,'protectHead')?[s.protectHead,s.protectTail]:[guard,guard];
}
// Legacy segments retain their existing display mapping. For a manual
// range only the middle moves at a different rate, matching the audio.
export function mapTimingFrame(s,frame,inverse=false){
 const src=s.end-s.start,dst=s.length;
 if(!Object.hasOwn(s,'protectHead')||src===dst)return inverse?s.start+(frame-s.at)*src/dst:s.at+(frame-s.start)*dst/src;
 const h=s.protectHead,t=s.protectTail,n=inverse?dst:src,m=inverse?src:dst,x=frame-(inverse?s.at:s.start),origin=inverse?s.start:s.at;
 return origin+(x<=h?x:x>=n-t?x+m-n:h+(x-h)*(m-h-t)/(n-h-t));
}
// Preserve original score-note boundaries inside a merged edit. Each internal
// portion retains its own onset/end protection; no cross-note spectral stretch.
export function expandTiming(segments,base){
 const boundaries=[...new Set(base.flatMap(s=>[s.start,s.end]))].sort((a,b)=>a-b),out=[];
 for(const s of segments){
  if(Object.hasOwn(s,'protectHead')||s.at===s.start&&s.length===s.end-s.start){out.push(s);continue;}
  const cuts=[s.start,...boundaries.filter(p=>p>s.start&&p<s.end),s.end];
  for(let i=0;i<cuts.length-1;i++){const a=cuts[i],b=cuts[i+1],at=s.at+Math.round((a-s.start)*s.length/(s.end-s.start)),end=s.at+Math.round((b-s.start)*s.length/(s.end-s.start));out.push({start:a,end:b,at,length:end-at});}
 }return out;
}
export function validateTiming(segments,plan,rate,frames){
 const base=initialSegments(plan,rate,frames);
 if(!Array.isArray(segments)||!segments.length||segments.length>Math.min(6500,base.length+512))fail();
 const out=segments.map(s=>{const keys=s&&Object.keys(s).sort().join(','),explicit=keys==='at,end,length,protectHead,protectTail,start';if(!s||(!explicit&&keys!=='at,end,length,start')||!integer(s.start,0,frames-1)||!integer(s.end,s.start+1,frames)||!integer(s.at,0,frames-1)||!integer(s.length,1,frames-s.at))fail();const n=s.end-s.start;
  if(s.at!==s.start||s.length!==n){if(n<Math.round(rate*.08)||s.length<Math.round(rate*.08))fail('이동·길이 편집은 최소 80ms 구간에 지원됩니다.');}
  if(explicit){const edge=Math.round(rate*.03),inside=Math.round(rate*.08);
   if(!integer(s.protectHead,edge,n)||!integer(s.protectTail,edge,n)||n-s.protectHead-s.protectTail<inside||s.length-s.protectHead-s.protectTail<inside)fail('보호 구간은 양끝 30ms 이상, 가운데 편집 구간은 80ms 이상이어야 합니다.');}
  if(s.length!==n){const [h,t]=timingAnchors(s,rate),ratio=(s.length-h-t)/(n-h-t);if(n>30*rate||ratio<.75||ratio>1.5)fail('보호 구간을 제외한 길이 비율은 75–150%, 원본 30초 이하만 지원합니다.');}
  return {start:s.start,end:s.end,at:s.at,length:s.length,...(explicit?{protectHead:s.protectHead,protectTail:s.protectTail}:{})};}).sort((a,b)=>a.start-b.start);
 let owner=0;for(const s of out){while(owner<base.length&&base[owner].end<=s.start)owner++;if(Object.hasOwn(s,'protectHead')&&(!base[owner]||s.start<base[owner].start||s.end>base[owner].end))fail('발음 보호 구간은 한 원본 음표 안에서만 지정할 수 있습니다.');}
 if(JSON.stringify(union(out.map(s=>[s.start,s.end])))!==JSON.stringify(union(base.map(s=>[s.start,s.end]))))fail('원본 음표 구간의 누락 또는 추가');
 const dest=[...out].sort((a,b)=>a.at-b.at);for(let i=1;i<dest.length;i++)if(dest[i].at<dest[i-1].at+dest[i-1].length)fail('편집 대상이 다른 음표와 겹칩니다.');
 const changed=expandTiming(out,base).filter(s=>s.at!==s.start||s.length!==s.end-s.start);
 if(changed.length>128)fail('변경 구간 128개 한도');
 for(const s of changed){const n=s.end-s.start;if(n<Math.round(rate*.08)||s.length<Math.round(rate*.08))fail('내부 보호 구간이 너무 짧습니다.');if(n!==s.length){const [h,t]=timingAnchors(s,rate),r=(s.length-h-t)/(n-h-t);if(n>30*rate||r<.75||r>1.5)fail('내부 음표의 보호 구간 길이 비율을 초과합니다.');}}
 return out;
}
export function splitSegment(segments,index,sourceAt,rate){
 const s=segments[index];if(!s||!integer(sourceAt,s.start+Math.round(rate*.08),s.end-Math.round(rate*.08)))fail('분할 지점 양쪽에 80ms 이상이 필요합니다.');
 if(Object.hasOwn(s,'protectHead'))fail('분할하기 전에 발음 보호 설정을 자동으로 되돌리세요.');
 const left=Math.round((sourceAt-s.start)*s.length/(s.end-s.start));if(left<rate*.08||s.length-left<rate*.08)fail();
 return [...segments.slice(0,index),{start:s.start,end:sourceAt,at:s.at,length:left},{start:sourceAt,end:s.end,at:s.at+left,length:s.length-left},...segments.slice(index+1)];
}
export function mergeSegments(segments,index){
 const a=segments[index],b=segments[index+1];if(!a||!b||a.end!==b.start||a.at+a.length!==b.at||a.length*(b.end-b.start)!==b.length*(a.end-a.start))fail('원본·출력 경계가 연속되고 길이 비율이 동일한 두 구간만 병합할 수 있습니다.');
 if(Object.hasOwn(a,'protectHead')||Object.hasOwn(b,'protectHead'))fail('병합하기 전에 발음 보호 설정을 자동으로 되돌리세요.');
 return [...segments.slice(0,index),{start:a.start,end:b.end,at:a.at,length:a.length+b.length},...segments.slice(index+2)];
}
export function createTimingHistory(plan,rate,frames){
 const initial=initialSegments(plan,rate,frames);let current=initial,past=[],future=[];const copy=x=>x.map(s=>({...s}));
 return {get value(){return copy(current);},snapshot:()=>({current:copy(current),past:past.map(copy),future:future.map(copy)}),restore(h){if(!h||!Array.isArray(h.past)||!Array.isArray(h.future)||h.past.length+h.future.length>100)fail();const check=x=>validateTiming(x,plan,rate,frames),c=check(h.current),p=h.past.map(check),f=h.future.map(check);current=c;past=p;future=f;},get canUndo(){return !!past.length;},get canRedo(){return !!future.length;},commit(v){const next=validateTiming(v,plan,rate,frames);if(JSON.stringify(next)===JSON.stringify(current))return false;past.push(current);if(past.length>100)past.shift();current=next;future=[];return true;},reset(){return this.commit(initial);},undo(){if(!past.length)return false;future.push(current);current=past.pop();return true;},redo(){if(!future.length)return false;past.push(current);current=future.pop();return true;}};
}
export function timingBody(bytes,sha,plan,segments){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength>120*1024*1024||!(/^[a-f0-9]{64}$/).test(sha))fail();
 const head=new TextEncoder().encode(JSON.stringify({version:TIMING_VERSION,sourceSha256:sha,plan,segments}));if(head.length>2*1024*1024)fail();
 const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,head.length,true);return new Blob([prefix,head,bytes],{type:'application/octet-stream'});
}

// One atomic operation for a selected source-note group. Splits are moved
// together. A merged segment touching an unselected note is never moved.
export function groupTimingEdit(segments,plan,rate,frames,indices,kind,delta){
 if(!Array.isArray(indices)||indices.length<2||new Set(indices).size!==indices.length||!['move','left','right'].includes(kind)||!Number.isSafeInteger(delta))fail('다중 시간 편집 입력 오류');
 const current=validateTiming(segments,plan,rate,frames),base=initialSegments(plan,rate,frames),chosen=new Set(indices);
 if(indices.some(i=>!integer(i,0,base.length-1)))fail('선택 음표 범위 오류');
 let j=0,count=0;const covered=new Map(indices.map(i=>[i,0]));
 const next=current.map(s=>{
  while(j<base.length&&base[j].end<=s.start)j++;
  const hits=[];for(let i=j;i<base.length&&base[i].start<s.end;i++)if(base[i].end>s.start)hits.push(i);
  const selected=hits.filter(i=>chosen.has(i));if(!selected.length)return s;
  if(selected.length!==hits.length)fail('병합 구간의 모든 음표를 선택해야 합니다.');
  if(kind!=='move'&&(hits.length!==1||s.start!==base[hits[0]].start||s.end!==base[hits[0]].end))fail('다중 길이 조절은 분할·병합되지 않은 음표에 지원됩니다.');
  for(const i of selected)covered.set(i,covered.get(i)+1);count++;
  return kind==='move'?{...s,at:s.at+delta}:kind==='left'?{...s,at:s.at+delta,length:s.length-delta}:{...s,length:s.length+delta};
 });
 if(!count||[...covered.values()].some(n=>!n))fail('선택 구간을 모두 찾을 수 없습니다.');
 return validateTiming(next,plan,rate,frames);
}
