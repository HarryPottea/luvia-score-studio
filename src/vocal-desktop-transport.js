// Shared transport coordinates; preview range does not truncate full song playback.
export function studioPlaybackWindow({duration,cursor,loop=false,start=0,end=duration,audition=false}){
 if(!Number.isFinite(duration)||duration<.05||!Number.isFinite(cursor))throw new Error('재생 시간 범위 오류');
 if(audition){
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+1e-6||end-start<.05||end-start>30)throw new Error('음표 청취 구간 오류');
  return {from:start,start,end:Math.min(duration,end),loop:false};
 }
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

// Only audition a contiguous, correctly mapped destination region. Split or
// rearranged noncontiguous notes are not silently treated as a single clip.
export function noteAuditionWindow(note,segments,rate,duration){
 if(!note||!Number.isFinite(rate)||rate<=0||!Number.isFinite(duration)||duration<=0||!Array.isArray(segments))return null;
 const lo=note.scoreStart*rate,hi=note.scoreEnd*rate;if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<=lo)return null;
 const ranges=[];let covered=0;
 for(const s of segments){const a=Math.max(lo,s.start),b=Math.min(hi,s.end);if(b<=a||s.end<=s.start||s.length<=0)continue;
  const x=s.at+(a-s.start)*s.length/(s.end-s.start),y=s.at+(b-s.start)*s.length/(s.end-s.start);ranges.push([x,y]);covered+=b-a;
 }
 if(!ranges.length||Math.abs(covered-(hi-lo))>2)return null;
 ranges.sort((a,b)=>a[0]-b[0]);let end=ranges[0][1];for(const r of ranges.slice(1)){if(Math.abs(r[0]-end)>2)return null;end=r[1];}
 const start=ranges[0][0]/rate,stop=end/rate;
 if(start<0||stop>duration+1e-6||stop-start<.05||stop-start>30)return null;
 return {start,end:Math.min(duration,stop)};
}

// Reuse decoded PCM across seeks, but cap the extra full-song float buffer.
// Very large songs retain a bounded-by-source window rather than a second full copy.
export function studioBufferWindow({frames,rate,start,end,shared,maxBytes=64*1024*1024}){
 if(!Number.isSafeInteger(frames)||frames<=0||!Number.isFinite(rate)||rate<=0||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>frames/rate+1e-6)throw Error('PCM 재생 범위 오류');
 const a=Math.min(frames,Math.round(start*rate)),b=Math.min(frames,Math.round(end*rate));
 if(b<=a)throw Error('빈 PCM 재생 구간');
 const whole=!!shared&&frames*4<=maxBytes;
 return {first:whole?0:a,last:whole?frames:b,offset:a/rate-(whole?0:a/rate),duration:(b-a)/rate,whole};
}

// Map the displayed destination segment back to its immutable source note.
// Use only with accepted timing output. Legacy editing remains source-based.
export function studioNoteHit(seconds,notes,segments,rate,destination=false){
 if(!Number.isFinite(seconds)||!Number.isFinite(rate)||rate<=0||!Array.isArray(notes)||!Array.isArray(segments))return null;
 const sample=seconds*rate,index=segments.findIndex(s=>destination?sample>=s.at&&sample<s.at+s.length:sample>=s.start&&sample<s.end);
 if(index<0)return null;
 const s=segments[index];if(s.end<=s.start||s.length<=0)return null;
 const source=destination?(s.start+(sample-s.at)*(s.end-s.start)/s.length)/rate:seconds;
 const note=notes.find(n=>source>=n.scoreStart&&source<n.scoreEnd&&n.centerCents!==null);
 if(!note)return null;
 return {note,index,start:(destination?s.at:s.start)/rate,end:(destination?s.at+s.length:s.end)/rate};
}
