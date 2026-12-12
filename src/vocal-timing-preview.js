import {validateTiming,expandTiming,initialSegments,timingAnchors} from './vocal-timing.js';
import {monitorPreviewWindow} from './vocal-monitor-source.js';
// Absolute source/destination samples are converted to the 48 kHz monitor.
export function timingPreviewPlan(segments,plan,wav,initial){
 const scale=48000/wav.rate,frame=x=>Math.round(x*scale);
 const origin=frame(initial.first),samples=Math.ceil((initial.last-initial.first)*scale),end=origin+samples;
 const changed=expandTiming(validateTiming(segments,plan,wav.rate,wav.frames),initialSegments(plan,wav.rate,wav.frames)).filter(s=>s.at!==s.start||s.length!==s.end-s.start);
 const packs=[initial],patches=[];let total=0;
 for(const s of changed){
  const start=frame(s.start),stop=frame(s.end),at=frame(s.at),length=frame(s.at+s.length)-at;
  const erase=start<end&&stop>origin,insert=at<end&&at+length>origin;
  if(!erase&&!insert)continue;
  let pack=-1,first=0,n=stop-start,head=0,tail=0;
  if(insert){
   if(n>30*48000||length>45*48000)throw Error('실시간 시간 편집 구간 한도 초과');
   total+=length;if(total>60*48000)throw Error('실시간 변경 PCM 총량 한도 초과');
   pack=packs.findIndex(x=>x.first<=s.start&&x.last>=s.end);
   if(pack<0){
    const r=monitorPreviewWindow(wav,s.start/wav.rate,{start:s.start/wav.rate,end:s.end/wav.rate});
    if(r.first>s.start||r.last<s.end)throw Error('실시간 시간 편집 원본 범위 오류');
    pack=packs.length;packs.push(r);
   }
   first=start-frame(packs[pack].first);
   if(n!==length){
    const anchors=timingAnchors(s,wav.rate);head=frame(s.start+anchors[0])-start;tail=stop-frame(s.end-anchors[1]);
    if(n-head-tail<=0||length-head-tail<=0)throw Error('실시간 발음 보호 범위 오류');
   }
  }
  patches.push({start:start-origin,end:stop-origin,at:at-origin,manual:Object.hasOwn(s,'protectHead'),pack,first,n,length,head,tail});
 }
 const frames=packs.reduce((sum,x)=>sum+Math.ceil((x.last-x.first)*100/wav.rate)+11,0);
 if(frames*2049*8>128*1024*1024)throw Error('실시간 시간 편집 분석 메모리 한도 초과');
 return {packs,patches};
}
