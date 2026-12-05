// Conservative register heuristic, not an official voice-model range.
export const REGISTER_OPTIONS=[['auto','자동 · 높은 남성 멜로디 −12'],['0','원음 (0)'],...Array.from({length:48},(_,i)=>i<24?i-24:i-23).map(n=>[String(n),(n>0?'+':'')+n+(n%12===0?' 반음 (옥타브)':' 반음')])];
export function validRegister(v){return typeof v==='string'&&REGISTER_OPTIONS.some(([k])=>k===v);}
export function registerShift(plan,model,mode='0'){
 if(!validRegister(mode))throw Error('가창 음역 설정 오류');
 if(!Array.isArray(plan?.notes)||!plan.notes.length||plan.notes.some(n=>!Number.isInteger(n.tone)||n.tone<0||n.tone>127))throw Error('가창 음표 오류');
 const tones=plan.notes.map(n=>n.tone).sort((a,b)=>a-b);
 const middle=(tones[Math.floor((tones.length-1)/2)]+tones[Math.ceil((tones.length-1)/2)])/2;
 // Only lower if the entire selected melody is C4 or higher and its median >= E4.
 const shift=mode==='auto'?(model?.gender==='남성'&&tones[0]>=60&&middle>=64?-12:0):Number(mode);
 if(tones[0]+shift<0||tones.at(-1)+shift>127)throw Error('이조 후 MIDI 음역 초과 · 가창 음정을 다시 설정하세요.');
 return shift;
}
export function applyVocalRegister(plan,model,mode='0'){
 const shift=registerShift(plan,model,mode);
 return shift===0?plan:{...plan,notes:plan.notes.map(n=>({...n,tone:n.tone+shift}))};
}
