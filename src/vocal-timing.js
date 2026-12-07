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
// Preserve original score-note boundaries inside a merged edit. Each internal
// portion retains its own onset/end protection; no cross-note spectral stretch.
export function expandTiming(segments,base){
 const boundaries=[...new Set(base.flatMap(s=>[s.start,s.end]))].sort((a,b)=>a-b),out=[];
 for(const s of segments){
  if(s.at===s.start&&s.length===s.end-s.start){out.push(s);continue;}
  const cuts=[s.start,...boundaries.filter(p=>p>s.start&&p<s.end),s.end];
  for(let i=0;i<cuts.length-1;i++){const a=cuts[i],b=cuts[i+1],at=s.at+Math.round((a-s.start)*s.length/(s.end-s.start)),end=s.at+Math.round((b-s.start)*s.length/(s.end-s.start));out.push({start:a,end:b,at,length:end-at});}
 }return out;
}
export function validateTiming(segments,plan,rate,frames){
 const base=initialSegments(plan,rate,frames);
 if(!Array.isArray(segments)||!segments.length||segments.length>Math.min(6500,base.length+512))fail();
 const out=segments.map(s=>{if(!s||Object.keys(s).sort().join(',')!=='at,end,length,start'||!integer(s.start,0,frames-1)||!integer(s.end,s.start+1,frames)||!integer(s.at,0,frames-1)||!integer(s.length,1,frames-s.at))fail();const n=s.end-s.start;
  if(s.at!==s.start||s.length!==n){if(n<Math.round(rate*.08)||s.length<Math.round(rate*.08))fail('이동·길이 편집은 최소 80ms 구간에 지원됩니다.');}
  if(s.length!==n){const g=timingGuard(s,rate),ratio=(s.length-2*g)/(n-2*g);if(n>30*rate||ratio<.75||ratio>1.5)fail('보호 구간을 제외한 길이 비율은 75–150%, 원본 30초 이하만 지원합니다.');}
  return {start:s.start,end:s.end,at:s.at,length:s.length};}).sort((a,b)=>a.start-b.start);
 if(JSON.stringify(union(out.map(s=>[s.start,s.end])))!==JSON.stringify(union(base.map(s=>[s.start,s.end]))))fail('원본 음표 구간의 누락 또는 추가');
 const dest=[...out].sort((a,b)=>a.at-b.at);for(let i=1;i<dest.length;i++)if(dest[i].at<dest[i-1].at+dest[i-1].length)fail('편집 대상이 다른 음표와 겹칩니다.');
 const changed=expandTiming(out,base).filter(s=>s.at!==s.start||s.length!==s.end-s.start);
 if(changed.length>128)fail('변경 구간 128개 한도');
 for(const s of changed){const n=s.end-s.start;if(n<Math.round(rate*.08)||s.length<Math.round(rate*.08))fail('내부 보호 구간이 너무 짧습니다.');if(n!==s.length){const g=timingGuard(s,rate),r=(s.length-2*g)/(n-2*g);if(n>30*rate||r<.75||r>1.5)fail('내부 음표의 보호 구간 길이 비율을 초과합니다.');}}
 return out;
}
export function splitSegment(segments,index,sourceAt,rate){
 const s=segments[index];if(!s||!integer(sourceAt,s.start+Math.round(rate*.08),s.end-Math.round(rate*.08)))fail('분할 지점 양쪽에 80ms 이상이 필요합니다.');
 const left=Math.round((sourceAt-s.start)*s.length/(s.end-s.start));if(left<rate*.08||s.length-left<rate*.08)fail();
 return [...segments.slice(0,index),{start:s.start,end:sourceAt,at:s.at,length:left},{start:sourceAt,end:s.end,at:s.at+left,length:s.length-left},...segments.slice(index+1)];
}
export function mergeSegments(segments,index){
 const a=segments[index],b=segments[index+1];if(!a||!b||a.end!==b.start||a.at+a.length!==b.at||a.length*(b.end-b.start)!==b.length*(a.end-a.start))fail('원본·출력 경계가 연속되고 길이 비율이 동일한 두 구간만 병합할 수 있습니다.');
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
