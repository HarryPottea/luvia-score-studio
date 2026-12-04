import {validatePlan,secondsAt} from './vocal-core.js';
import {timelineFor,renderIdentity} from './vocal-workflow.js';
const fail=m=>{throw Error(m);};
// Region previews slice the edited render plan, never the original score or
// the note-editor's range identity. Crossing ties/continuations are blocked.
export function regionPlan(plan,first,last){
 validatePlan(plan);const t=timelineFor(plan),i=first-plan.startMeasure,j=last-plan.startMeasure;
 if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||!Array.isArray(plan.measures)||i<0||j<i||j>=plan.measures.length)fail('현재 가창 범위 안에서 미리 들을 마디를 선택하세요.');
 const left=plan.measures[i].start,right=plan.measures[j].end;
 if(i===0&&j===plan.measures.length-1)return structuredClone(plan);
 if(plan.notes.some(n=>n.position===right&&n.lyric==='+'))fail('연음 경계를 포함하도록 구간을 넓혀 주세요.');
 const source=plan.notes.filter(n=>n.position<right&&n.position+n.duration>left);
 if(!source.length)fail('선택 구간에 가창 음표가 없습니다.');
 if(source.some(n=>n.position<left||n.position+n.duration>right)||source[0].lyric==='+')fail('붙임줄 또는 연음 경계를 포함하도록 구간을 넓혀 주세요.');
 const notes=source.map(n=>({...n,position:n.position-left,...(n.edit?{edit:structuredClone(n.edit)}:{})}));
 const active=plan.tempos.filter(x=>x.position<=left).at(-1);
 const out={...plan,notes,duration:right-left,startMeasure:first,measures:plan.measures.slice(i,j+1).map(m=>({start:m.start-left,end:m.end-left})),tempos:[{position:0,bpm:active.bpm},...plan.tempos.filter(x=>x.position>left&&x.position<right).map(x=>({position:x.position-left,bpm:x.bpm}))],timeline:{...plan.timeline,startTick:t.startTick+left,endTick:t.startTick+right},selection:{...plan.selection}};
 validatePlan(out);timelineFor(out);
 // Avoid inherited counts from an unrelated longer range.
 delete out.selection;
 return out;
}
// A/B permits different expression/model settings, but not different score
// notes or time axes. The caller also binds both slots to one document epoch.
export function compareKey(plan){
 return JSON.stringify({timeline:timelineFor(plan),notes:plan.notes.map(n=>[n.position,n.duration,n.tone,n.lyric]),startMeasure:plan.startMeasure});
}
export class ScorePlanMemo{
 constructor(build){this.build=build;this.doc=null;this.source=null;this.key=null;this.plan=null;this.hits=0;this.misses=0;}
 get(doc,source,options){const key=JSON.stringify(options);if(this.doc===doc&&this.source===source&&this.key===key&&this.plan){this.hits++;return this.plan;}
 const p=this.build(doc,options);this.doc=doc;this.source=source;this.key=key;this.plan=p;this.misses++;return p;}
 clear(){this.doc=null;this.source=null;this.key=null;this.plan=null;}
}
export class PreviewSlots{
 constructor(cache){this.cache=cache;this.slots={A:null,B:null};}
 pin(slot,clip){if(!['A','B'].includes(slot)||!this.cache.items.has(clip.identity))fail('캐시에 저장된 미리 듣기 음원이 필요합니다.');
 const other=this.slots[slot==='A'?'B':'A'];if(other&&(other.doc!==clip.doc||other.source!==clip.source||other.key!==compareKey(clip.plan)))fail('A/B는 동일 악보·동일 가창 구간에서만 비교할 수 있습니다. 먼저 비교를 비우세요.');
 this.slots[slot]={identity:clip.identity,doc:clip.doc,source:clip.source,key:compareKey(clip.plan),label:clip.model.label,range:clip.plan.startMeasure+'–'+(clip.plan.startMeasure+clip.plan.measures.length-1)};
 }
 get(slot,doc,source){const s=this.slots[slot];if(!s||s.doc!==doc||s.source!==source)return null;return this.cache.get(s.identity)||null;}
 clear(){this.slots={A:null,B:null};}
 prune(){for(const k of ['A','B'])if(this.slots[k]&&!this.cache.items.has(this.slots[k].identity))this.slots[k]=null;}
}
