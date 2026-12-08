import {validatePlan,validateNoteEdit,secondsAt} from './vocal-core.js';
// Review-only Hangul surface pronunciation candidates for adjacent singing notes.
// This is not a morphological analyzer: note boundaries are not word boundaries.
// No implicit model change, original lyric rewrite, or claims of native quality.
// Reference: https://www.korean.go.kr/kornorms/regltn/regltnView.do?regltn_code=0002
const liaison=new Map([[1,0],[2,1],[4,2],[7,3],[8,5],[16,6],[17,7],[19,9],[20,10],[22,12],[23,14],[24,15],[25,16],[26,17]]);
const stopK=new Set([1,2,24]),stopT=new Set([7,19,20,22,23,25]),stopP=new Set([17,26]);
const tense=new Map([[0,1],[3,4],[7,8],[9,10],[12,13]]);
const split=s=>{if(typeof s!=='string'||s.length!==1||s<'가'||s>'힣')return null;const n=s.charCodeAt(0)-0xac00;return {l:Math.floor(n/588),v:Math.floor(n/28)%21,t:n%28};};
const join=({l,v,t})=>String.fromCharCode(0xac00+l*588+v*28+t);
export function suggestKoreanPronunciation(notes,{protectedIndices=[]}={}){
 if(!Array.isArray(notes)||notes.length>10000)throw Error('가창 음표 목록 오류');
 const protectedSet=new Set(protectedIndices),result=notes.map(n=>n.lyric),reasons=new Map();
 function add(i,rule){const old=reasons.get(i)||[];reasons.set(i,[...old,rule]);}
 for(let i=0;i+1<notes.length;i++){
  const a=notes[i],b=notes[i+1];
  if(protectedSet.has(i)||protectedSet.has(i+1)||a.edit?.lyric!==undefined||b.edit?.lyric!==undefined||!Number.isSafeInteger(a.position)||!Number.isSafeInteger(a.duration)||a.duration<=0||a.position+a.duration!==b.position)continue;
  const x=split(result[i]),y=split(result[i+1]);
  if(!x||!y||!x.t)continue;
  let rule=null;
  if(y.l===11&&liaison.has(x.t)){
   const palatal=y.v===20&&(x.t===7||x.t===25);
   y.l=palatal?(x.t===7?12:14):liaison.get(x.t);
   x.t=0;rule=palatal?'구개음화 후보':'연음 후보';
  }else if(y.l===2||y.l===6){
   if(stopK.has(x.t)){x.t=21;rule='비음화 후보';}
   else if(stopT.has(x.t)){x.t=4;rule='비음화 후보';}
   else if(stopP.has(x.t)){x.t=16;rule='비음화 후보';}
  }else if(tense.has(y.l)&&(stopK.has(x.t)||stopT.has(x.t)||stopP.has(x.t))){
   x.t=stopK.has(x.t)?1:stopT.has(x.t)?7:17;
   y.l=tense.get(y.l);rule='경음화 후보';
  }
  if(!rule)continue;
  const left=join(x),right=join(y);
  if(left!==result[i]){result[i]=left;add(i,rule);}
  if(right!==result[i+1]){result[i+1]=right;add(i+1,rule);}
 }
 return result.flatMap((lyric,index)=>lyric!==notes[index].lyric?[{index,original:notes[index].lyric,lyric,reasons:reasons.get(index)||[]}]:[]);
}

// Identical model, score, geometry and expressions; change only reviewed lyric overrides.
// Do not apply the B plan to the user's project or rewrite the score.
export function pronunciationComparison(plan,model){
 if(model?.phonemizer!=='diffsinger-dictionary'||model.noteEditVersion!==1)throw Error('사전 기반 보컬의 발음 비교만 지원합니다.');
 validatePlan(plan);if(secondsAt(plan,plan.duration)>30)throw Error('발음 비교는 30초 이하 구간을 선택하세요.');
 const changes=suggestKoreanPronunciation(plan.notes);
 if(!changes.length)throw Error('비교할 발음 후보가 없습니다.');
 if(changes.length>24)throw Error('발음 후보가 24개를 초과합니다. 더 짧은 구간을 선택하세요.');
 const a=structuredClone(plan),b=structuredClone(plan);
 for(const c of changes){const n=b.notes[c.index];if(n.lyric!==c.original||n.edit?.lyric!==undefined)throw Error('기존 발음 편집 보호');n.edit={...n.edit,lyric:c.lyric};validateNoteEdit(n.edit,n,model);}
 validatePlan(b);return {a,b,changes};
}
