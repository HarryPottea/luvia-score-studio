// Shared transport coordinates; preview range does not truncate full song playback.
export function studioPlaybackWindow({duration,cursor,loop=false,start=0,end=duration}){
 if(!Number.isFinite(duration)||duration<.05||!Number.isFinite(cursor))throw new Error('재생 시간 범위 오류');
 if(!loop){return {from:cursor>=duration-.05?0:Math.max(0,cursor),start:0,end:duration,loop:false};}
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+1e-6||end-start<.05||end-start>30)throw new Error('반복 구간은 0.05–30초입니다.');
 return {from:cursor>=start&&cursor<end-.001?cursor:start,start,end:Math.min(duration,end),loop:true};
}
export function studioClockPosition({now,startClock,from,to,loop,loopStart=from}){
 if(![now,startClock,from,to,loopStart].every(Number.isFinite)||to<=from||loopStart>from||loopStart<0)return null;
 const elapsed=Math.max(0,now-startClock);
 if(!loop||elapsed<to-from)return Math.min(to,from+elapsed);
 return loopStart+(elapsed-(to-from))%(to-loopStart);
}
