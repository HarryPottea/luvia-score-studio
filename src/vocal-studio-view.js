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
