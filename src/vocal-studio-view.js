// Shared workspace coordinate and gesture contract. Source and destination time are distinct.
import {mapTimingFrame} from './vocal-timing.js';
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function gestureKind({x,left,right,dx=0,dy=0,edge=7,threshold=4}){
 if(Math.abs(x-left)<=edge)return 'left';
 if(Math.abs(x-right)<=edge)return 'right';
 if(Math.max(Math.abs(dx),Math.abs(dy))<threshold)return null;
 return Math.abs(dx)>Math.abs(dy)?'move':'pitch';
}
export function sourceToDestination(seconds,segments,rate){
 const sample=seconds*rate,s=segments.find(s=>sample>=s.start&&sample<s.end);
 return s?mapTimingFrame(s,sample)/rate:seconds;
}
export function destinationToSource(seconds,segments,rate){
 const sample=seconds*rate,s=segments.find(s=>sample>=s.at&&sample<s.at+s.length);
 return s?mapTimingFrame(s,sample,true)/rate:null;
}
export function playbackPosition({now,startClock,from,to,loop}){
 if(![now,startClock,from,to].every(Number.isFinite)||to<=from)return null;
 const elapsed=Math.max(0,now-startClock),duration=to-from;
 return loop?from+elapsed%duration:Math.min(to,from+elapsed);
}
export function visibleTime(seconds,start,span){return Number.isFinite(seconds)&&span>0&&seconds>=start&&seconds<=start+span?(seconds-start)/span:null;}

// Preserve the user's zoom within a score; fit a changed score/register, and
// bring an otherwise unreachable measured note into view without altering audio.
export function desktopPitchWindow({min,max,baseMin,baseMax,observed=[]}){
 const centers=observed.filter(v=>Number.isFinite(v)&&v>=0&&v<=127);
 if(!centers.length||centers.some(v=>v>=min+.5&&v<=max-.5))return {min,max,baseMin,baseMax};
 const lo=Math.max(0,Math.floor(Math.min(...centers))-3),hi=Math.min(127,Math.ceil(Math.max(...centers))+3);
 const low=Math.min(baseMin,lo),high=Math.max(baseMax,hi);
 return {min:low,max:high,baseMin:low,baseMax:high};
}
export function desktopDragThreshold(pixelsPerSemitone){return Math.max(.75,Math.min(4,pixelsPerSemitone*.35));}

// Selection uses displayed score or destination rectangles, not raw source times.
export function marqueeIndices(notes,a,b){
 const lo=Math.min(a.sec,b.sec),hi=Math.max(a.sec,b.sec),low=Math.min(a.m,b.m),high=Math.max(a.m,b.m);
 if(Math.abs(a.x-b.x)<2||Math.abs(a.y-b.y)<2)return [];
 return [...new Set(notes.filter(n=>n.end>=lo&&n.start<=hi&&n.midi+.41>=low&&n.midi-.41<=high).map(n=>n.index))];
}
export const minimumEditorTimeSpan=duration=>Math.min(duration,.08);
export const minimumEditorPitchSpan=baseSpan=>Math.min(baseSpan,1);
export function fitNoteWindow(notes,duration,basePitchSpan){
 if(!notes.length||!(duration>0)||!(basePitchSpan>0))return null;
 let a=duration,b=0,lo=127,hi=0;
 for(const n of notes){if(![n.start,n.end,n.midi].every(Number.isFinite))return null;a=Math.min(a,n.start);b=Math.max(b,n.end);lo=Math.min(lo,n.midi);hi=Math.max(hi,n.midi);}
 const span=clamp((b-a)*1.3,minimumEditorTimeSpan(duration),duration),pitchSpan=clamp(Math.max(hi-lo+2,Math.min(basePitchSpan,2)),1,127),minMidi=clamp((lo+hi-pitchSpan)/2,0,127-pitchSpan);
 return {span,start:clamp((a+b-span)/2,0,duration-span),minMidi,maxMidi:minMidi+pitchSpan};
}

// The active display timeline may be the immutable score/source timeline or
// the accepted destination timeline. This transform is intentionally agnostic;
// choosing the timeline must happen before calling it rather than by pixel math.
export function editorTransform({left,right,top,bottom,start,span,minMidi,maxMidi}){
 const dx=right-left,dy=bottom-top,pitches=maxMidi-minMidi;
 if(![left,right,top,bottom,start,span,minMidi,maxMidi].every(Number.isFinite)||!(dx>0&&dy>0&&span>0&&pitches>0))return null;
 return {
  x:seconds=>left+(seconds-start)/span*dx,
  y:midi=>bottom-(midi-minMidi)/pitches*dy,
  seconds:x=>start+(x-left)/dx*span,
  midi:y=>minMidi+(bottom-y)/dy*pitches
 };
}

export function editorClientPoint(event,rect,geometry){
 if(!rect||![rect.left,rect.top,rect.width,rect.height,geometry.width,geometry.height,event.clientX,event.clientY].every(Number.isFinite)||!(rect.width>0&&rect.height>0&&geometry.width>0&&geometry.height>0))return null;
 const axes=editorTransform(geometry);
 if(!axes)return null;
 const x=(event.clientX-rect.left)*geometry.width/rect.width,y=(event.clientY-rect.top)*geometry.height/rect.height;
 return {x,y,sec:axes.seconds(x),m:axes.midi(y)};
}

// Captures an accepted timing layout for a pointer gesture/paint pass.
// No identity fallback is allowed inside holes in the destination timeline.
export function editorDestinationTimeline(segments,rate){
 if(!Number.isFinite(rate)||rate<=0||!Array.isArray(segments)||!segments.length)return null;
 const ordered=[];
 for(const s of segments){
  const {start,end,at,length}=s;
  if(![start,end,at,length].every(Number.isFinite)||start<0||at<0||end<=start||length<=0)return null;
  ordered.push({a:start/rate,b:end/rate,l:at/rate,r:(at+length)/rate,seg:{...s}});
 }
 ordered.sort((a,b)=>a.l-b.l);
 if(ordered.some((s,i)=>i&&s.l<ordered[i-1].r-1e-10))return null;
 const toDisplay=(s,t)=>mapTimingFrame(s.seg,t*rate)/rate;
 const toSource=(s,t)=>mapTimingFrame(s.seg,t*rate,true)/rate;
 return {
  sourceAt(display){const s=ordered.find(x=>display>=x.l&&display<x.r);return s?toSource(s,display):null;},
  slices(displayStart,displayEnd,sourceStart=-Infinity,sourceEnd=Infinity){
   const result=[];
   for(const s of ordered){
    if(s.r<=displayStart)continue;
    if(s.l>=displayEnd)break;
    const from=Math.max(s.a,sourceStart,toSource(s,Math.max(s.l,displayStart)));
    const to=Math.min(s.b,sourceEnd,toSource(s,Math.min(s.r,displayEnd)));
    if(to>from)result.push({from,to,x:t=>toDisplay(s,t)});
   }
   return result;
  }
 };
}

// Emit disjoint voiced frame runs; the caller must moveTo at each run so
// analysis holes and slice boundaries can never be bridged by a line.
export function forEachVoicedRun(frames,from,to,visit){
 const first=Math.max(0,Math.ceil(from*100-1e-8)),last=Math.min(frames.length,Math.ceil(to*100-1e-8));
 let ready=false;
 for(let i=first;i<last;i++){
  const hz=frames[i]?.[0];if(!Number.isFinite(hz)||hz<=0){ready=false;continue;}
  visit(i,hz,!ready);ready=true;
 }
}

// Filled note geometry follows only contiguous measured F0 frames. The
// caller draws the full editable score/timing bounds separately.
export function voicedNoteSpans(frames,start,end){
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
 const spans=[];let first=-1,last=-1;
 const append=()=>{if(first>=0){const from=Math.max(start,first/100),to=Math.min(end,(last+1)/100);if(to>from)spans.push({from,to});}};
 forEachVoicedRun(frames,Math.floor(start*100+1e-8)/100,end,(i,_hz,newRun)=>{
  if(newRun){append();first=i;}
  last=i;
 });
 append();return spans;
}

// Source-ordered non-overlapping plan notes and validated timing segments
// intersect in one sweep. The output order stays in source-note order.
export function mapEditorRegions(notes,segments,rate,center){
 const out=[];let first=0;
 for(const n of notes){
  const a=n.scoreStart*rate,b=n.scoreEnd*rate;
  while(first<segments.length&&segments[first].end<=a)first++;
  const midi=center(n);if(midi===null)continue;
  for(let i=first;i<segments.length&&segments[i].start<b;i++){
   const s=segments[i],lo=Math.max(s.start,a),hi=Math.min(s.end,b);if(hi<=lo)continue;
   const map=point=>mapTimingFrame(s,point)/rate;
   out.push({index:n.index,start:map(lo),end:map(hi),midi});
  }
 }
 return out;
}
