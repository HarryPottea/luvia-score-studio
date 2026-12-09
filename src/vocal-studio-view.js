// Shared workspace coordinate and gesture contract. Source and destination time are distinct.
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function gestureKind({x,left,right,dx=0,dy=0,edge=7,threshold=4}){
 if(Math.abs(x-left)<=edge)return 'left';
 if(Math.abs(x-right)<=edge)return 'right';
 if(Math.max(Math.abs(dx),Math.abs(dy))<threshold)return null;
 return Math.abs(dx)>Math.abs(dy)?'move':'pitch';
}
export function sourceToDestination(seconds,segments,rate){
 const sample=seconds*rate,s=segments.find(s=>sample>=s.start&&sample<s.end);
 return s?(s.at+(sample-s.start)*s.length/(s.end-s.start))/rate:seconds;
}
export function destinationToSource(seconds,segments,rate){
 const sample=seconds*rate,s=segments.find(s=>sample>=s.at&&sample<s.at+s.length);
 return s?(s.start+(sample-s.at)*(s.end-s.start)/s.length)/rate:null;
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
export function fitNoteWindow(notes,duration,basePitchSpan){
 if(!notes.length||!(duration>0)||!(basePitchSpan>0))return null;
 let a=duration,b=0,lo=127,hi=0;
 for(const n of notes){if(![n.start,n.end,n.midi].every(Number.isFinite))return null;a=Math.min(a,n.start);b=Math.max(b,n.end);lo=Math.min(lo,n.midi);hi=Math.max(hi,n.midi);}
 const span=clamp((b-a)*1.3,Math.min(duration,Math.max(.05,duration/8)),duration),pitchSpan=clamp(Math.max(hi-lo+2,basePitchSpan/4),1,127),minMidi=clamp((lo+hi-pitchSpan)/2,0,127-pitchSpan);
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
