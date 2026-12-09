// The underlying DSP histories remain the source of truth. This journal only
// records which domain committed, and moves after that domain accepts replay.
const domains=['pitch','timing'],limit=100;
export function validateOrderedHistory(value,histories){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='future,past')throw Error('통합 편집 이력 형식 오류');
 const {past,future}=value;
 if(!Array.isArray(past)||!Array.isArray(future)||past.length+future.length>limit||[...past,...future].some(x=>!domains.includes(x)))throw Error('통합 편집 이력 범위 오류');
 if(histories)for(const side of ['past','future'])for(const domain of domains){
  if(value[side].filter(x=>x===domain).length>(histories[domain]?.[side]?.length??0))throw Error('통합 편집 이력과 원본 이력 불일치');
 }
 return {past:[...past],future:[...future]};
}
export function createOrderedHistory(){
 let past=[],future=[];
 return {
  get known(){return !!(past.length||future.length);},
  peek(dir){return (dir==='undo'?past:future).at(-1)??null;},
  record(domain){
   if(!domains.includes(domain))throw Error('Unknown edit domain');
   past.push(domain);if(past.length>limit)past.shift();future=[];
  },
  travel(dir,apply){
   if(dir!=='undo'&&dir!=='redo')return false;
   const from=dir==='undo'?past:future,to=dir==='undo'?future:past,domain=from.at(-1);
   if(!domain||!apply(domain,dir))return false;
   from.pop();to.push(domain);return true;
  },
  clear(){past=[];future=[];},
  snapshot(){return {past:[...past],future:[...future]};},
  restore(value,histories){({past,future}=validateOrderedHistory(value,histories));}
 };
}
