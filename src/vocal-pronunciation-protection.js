// Acoustic *suggestions*, not a Korean forced aligner. F0/RMS cannot identify
// actual phonemes or all voiced consonants. Existing source/score edits are
// never altered until a user accepts an explicit candidate.
import {validateAnalysis,scoreTimeMap,midiFromHz} from './vocal-analysis.js';
import {initialSegments,validateTiming,mapTimingFrame} from './vocal-timing.js';
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
const unknown=reason=>({status:'unknown',reason});
export function suggestVowelWindow(analysis,plan,index){
 validateAnalysis(analysis);
 const clock=scoreTimeMap(plan),n=plan.notes[index];
 if(!n)return unknown('선택 음표 없음');
 const lyric=(n.edit?.lyric??n.lyric).normalize('NFC');
 if(!/^[가-힣]$/.test(lyric))return unknown('한 음절 한글 가사만 추천합니다.');
 const code=lyric.charCodeAt(0)-0xac00,onset=Math.floor(code/588),coda=code%28,vowel=Math.floor(code/28)%21;
 const start=clock.tickToSeconds(n.position),end=clock.tickToSeconds(n.position+n.duration),duration=end-start;
 const lo=Math.ceil(start*100-1e-8),hi=Math.min(analysis.frames.length,Math.floor(end*100+1e-8));
 if(duration<.18||hi-lo<18||end>analysis.samples/analysis.rate+.001)return unknown('충분한 분석 구간 없음');
 const rows=analysis.frames.slice(lo,hi),voiced=rows.filter(f=>f[0]>0);
 if(voiced.length<10)return unknown('유성 모음 후보 부족');
 const center=median(voiced.map(f=>100*midiFromHz(f[0]))),energy=median(voiced.map(f=>f[3]));
 if(energy<.003)return unknown('유성 에너지 부족');
 // Conservative minimum edges; not measured consonant durations.
 // Aspirated/tense and glide-bearing syllables reserve additional onset.
 const complexOnset=[1,4,8,10,13,14,15,16,17,18].includes(onset)||[2,3,6,7,9,10,11,14,15,16,19].includes(vowel);
 const minHead=onset===11&&!complexOnset?.04:complexOnset?.09:.06,minTail=coda?.08:.04;
 const floor=Math.max(.003,energy*.16);
 const runs=[];let run=-1;
 for(let i=lo;i<=hi;i++){
  const f=analysis.frames[i],good=i<hi&&i/100>=start+minHead-1e-8&&(i+1)/100<=end-minTail+1e-8&&f[0]>0&&f[3]>=floor&&Math.abs(100*midiFromHz(f[0])-center)<=350;
  if(good&&run<0)run=i;
  if(!good&&run>=0){runs.push({from:run,to:i,length:i-run});run=-1;}
 }
 runs.sort((a,b)=>b.length-a.length||a.from-b.from);
 const main=runs[0];
 if(!main||main.length<12||main.length<Math.ceil((hi-lo)*.35))return unknown('연속 모음 후보 부족');
 if(runs[1]?.length>=Math.max(8,main.length*.35))return unknown('여러 유성 구간: 호흡·연음 경계를 직접 확인하세요.');
 // Reserve two extra 10 ms frames inside the evidence interval. Round
 // percentage inwards, never permit editing beyond the acoustic proposal.
 const a=(main.from+2)/100,b=(main.to-2)/100;
 const from=Math.ceil((a-start)/duration*100-1e-8),to=Math.floor((b-start)/duration*100+1e-8);
 if(to-from<5||(to-from)*duration/100<.08)return unknown('보호 후 모음 구간 부족');
 const nSamples=Math.round(end*analysis.rate)-Math.round(start*analysis.rate);
 const head=Math.ceil(nSamples*from/100),tail=Math.ceil(nSamples*(100-to)/100);
 if(nSamples-head-tail<Math.round(analysis.rate*.08))return unknown('샘플 경계 보호 범위 부족');
 return {status:'review',reason:'F0·RMS 연속 구간 기반 추정 — 직접 청취 확인 필요',index,lyric,dspRange:[from,to],protectHead:head,protectTail:tail,startSample:Math.round(start*analysis.rate),endSample:Math.round(end*analysis.rate),voicedFrames:main.length};
}
export function suggestedTimingAnchors(analysis,plan,segments,index){
 const s=segments[index],base=initialSegments(plan,analysis.rate,analysis.samples);
 if(!s)return unknown('시간 편집 구간 없음');
 const noteIndex=base.findIndex(b=>b.start===s.start&&b.end===s.end);
 if(noteIndex<0)return unknown('분할·병합 구간은 수동 보호를 사용하세요.');
 const suggestion=suggestVowelWindow(analysis,plan,noteIndex);
 if(suggestion.status!=='review')return suggestion;
 const next={...s,protectHead:suggestion.protectHead,protectTail:suggestion.protectTail};
 try{validateTiming(segments.map((v,i)=>i===index?next:v),plan,analysis.rate,analysis.samples);}
 catch(e){return unknown(e.message);}
 return suggestion;
}
// Protect occupied rests in destination coordinates. Only newly changed
// intervals are inspected; old project histories are not rewritten. A
// 10ms analysis cell that overlaps original note audio is still inspected
// if its uncovered part would be overwritten. Conservative false positives
// can be reviewed by explicitly disabling the guard.
export function occupiedRestConflicts(analysis,plan,previous,next){
 validateAnalysis(analysis);
 next=validateTiming(next,plan,analysis.rate,analysis.samples);
 const base=initialSegments(plan,analysis.rate,analysis.samples),hop=analysis.rate/100,conflicts=[];
 const old=new Map(previous.map(s=>[s.start+':'+s.end,s]));
 const rests=[];let edge=0;
 for(const s of base){if(s.start>edge)rests.push([edge,s.start]);edge=Math.max(edge,s.end);}
 if(edge<analysis.samples)rests.push([edge,analysis.samples]);
 for(const s of next){
  const prev=old.get(s.start+':'+s.end);
  if(s.at===s.start&&s.length===s.end-s.start||prev?.at===s.at&&prev?.length===s.length)continue;
  let low=0,high=rests.length;while(low<high){const mid=(low+high)>>1;if(rests[mid][1]<=s.at)low=mid+1;else high=mid;}
  for(let j=low;j<rests.length;j++){const [a,b]=rests[j];
   if(a>=s.at+s.length)break;
   const lo=Math.max(a,s.at),hi=Math.min(b,s.at+s.length);
   for(let k=Math.floor(lo/hop);k<Math.ceil(hi/hop);k++){
    const f=analysis.frames[k];
    if(f&&(f[3]>=.005||Math.max(Math.abs(f[1]),Math.abs(f[2]))>=.025)){
     conflicts.push({at:s.at,from:Math.max(lo,k*hop),to:Math.min(hi,(k+1)*hop)});break;
    }
   }
  }
 }
 return conflicts;
}
// A late split preserves the two external anchors and explicitly protects
// 30ms on each side of the new vowel seam. Reject rather than compress or
// move protected samples to force an invalid split.
export function splitProtectedVowel(analysis,plan,segments,index){
 const s=segments[index],r=suggestedTimingAnchors(analysis,plan,segments,index);
 if(!s||r.status!=='review')throw Error(r.reason);
 const rate=analysis.rate,edge=Math.round(rate*.03),inside=Math.round(rate*.08);
 const head=s.protectHead??r.protectHead,tail=s.protectTail??r.protectTail;
 const vowelFrom=s.start+Math.max(head,r.protectHead),vowelTo=s.end-Math.max(tail,r.protectTail);
 const cut=Math.round(vowelFrom+(vowelTo-vowelFrom)*.7);
 if(cut-vowelFrom<edge+inside||vowelTo-cut<edge+inside)throw Error('후반 모음 분할에 충분한 보호 구간이 없습니다.');
 const protectedSegment={...s,protectHead:head,protectTail:tail};
 const at=Math.round(mapTimingFrame(protectedSegment,cut));
 const left={start:s.start,end:cut,at:s.at,length:at-s.at,protectHead:head,protectTail:edge};
 const right={start:cut,end:s.end,at,length:s.at+s.length-at,protectHead:edge,protectTail:tail};
 return validateTiming([...segments.slice(0,index),left,right,...segments.slice(index+1)],plan,rate,analysis.samples);
}
