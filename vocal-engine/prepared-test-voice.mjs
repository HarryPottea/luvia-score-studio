// Private prepared-preview test signal. Generated locally; not a singing
// model, artist imitation, or available in a normal packaged installation.
import {secondsAt,validatePlan} from '../src/vocal-core.js';
import {encodePcm16} from '../src/vocal-workflow.js';
export const preparedTestVoice=Object.freeze({
 id:'jwoo-prepared-test-tone',label:'실기기 검증용 테스트 음원 (설치 불필요)',gender:'여성',
 credit:'J-WOO Studio · 합성 테스트 신호',termsUrl:'https://j-woo.production-cew.com',
 noteEditVersion:1,expressions:[]
});
export function preparedTestWav(input){
 const plan=validatePlan(input),rate=48000;
 const count=Math.ceil(rate*secondsAt(plan,plan.duration));
 if(count<rate/2||count>rate*60||!plan.notes.length||plan.notes.length>32)
  throw Error('Use the supplied short test score.');
 const notes=plan.notes.map(n=>({first:Math.round(rate*secondsAt(plan,n.position)),
   last:Math.round(rate*secondsAt(plan,n.position+n.duration)),hz:440*2**((n.tone-69)/12)}));
 let phase=0,index=0;
 return encodePcm16({rate,channels:1,frames:count,sample:i=>{
  while(index<notes.length&&i>=notes[index].last){index++;phase=0;}
  const note=notes[index];if(!note||i<note.first)return 0;
  const t=(i-note.first)/rate, end=(note.last-note.first)/rate;
  const shift=105*(t/end-.5)+38*Math.sin(2*Math.PI*4.5*t);
  const envelope=Math.min(1,t*120,(end-t)*120);
  phase+=2*Math.PI*note.hz*2**(shift/1200)/rate;
  return .14*envelope*(Math.sin(phase)+.17*Math.sin(2*phase)+.055*Math.sin(3*phase));
 }});
}
