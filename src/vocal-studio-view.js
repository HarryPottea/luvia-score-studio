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
