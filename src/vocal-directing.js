// Draft presets are deliberately capability-aware. A preset never edits lyrics
// or timing, and is not a promise of subjective vocal quality.
export const DIRECTING_PRESETS=Object.freeze({
 neutral:{pitch:[0,0,0],vibrato:[0,175,25],breath:0,power:0,expression:100,dynamics:0},
 gentle:{pitch:[-35,0,0],vibrato:[40,200,25],breath:30,power:-20,expression:85,dynamics:-20},
 musical:{pitch:[-65,0,15],vibrato:[65,175,45],breath:0,power:40,expression:95,dynamics:15},
 firm:{pitch:[0,0,0],vibrato:[30,160,30],breath:-20,power:55,expression:85,dynamics:20}
});
export function directingPreset(key,caps){
 if(!Object.hasOwn(DIRECTING_PRESETS,key))throw Error('Unknown expression preset');
 const p=DIRECTING_PRESETS[key],s=new Set(caps||[]),e={};
 if(s.has('pitch'))e.pitch=p.pitch.map((c,i)=>({at:[0,25,100][i],cents:c,shape:'io'}));
 if(s.has('vibrato'))e.vibrato={length:p.vibrato[0],period:p.vibrato[1],depth:p.vibrato[2],in:10,out:10};
 for(const [k,c] of [['breath','brec'],['power','tenc'],['expression','pexp'],['dynamics','dyn']])if(s.has(c))e[k]=p[k];
 return e;
}
// Illustrative envelope, not a measurement of synthesized F0.
export function vibratoPreview(v,ms,samples=161){
 if(!Number.isFinite(ms)||ms<=0||!v||!Number.isFinite(v.period)||v.period<5||!Number.isFinite(v.length)||v.length<0||v.length>100||!Number.isFinite(v.depth)||v.depth<5||v.depth>200||!Number.isFinite(v.in)||!Number.isFinite(v.out)||v.in<0||v.out<0||v.in+v.out>100)return [];
 const begin=1-v.length/100;
 return Array.from({length:samples},(_,i)=>{const x=i/(samples-1),r=v.length?(x-begin)/(1-begin):-1;const fade=r<0?0:Math.min(1,v.in?r/(v.in/100):1,v.out?(1-r)/(v.out/100):1);return {at:x*100,cents:fade<=0?0:Math.max(0,fade)*v.depth*Math.sin(2*Math.PI*Math.max(0,x-begin)*ms/v.period)};});
}
// Per-source/track edit history. Bounded by both entries and serialized size.
// An oversized reset still applies but clears history instead of retaining
// an unbounded copy. History does not travel across model/range/score changes.
export class DirectingHistory{
 constructor(){this.undo=[];this.redo=[];}
 record(before,after){
  const a=JSON.stringify([...before]),b=JSON.stringify([...after]);if(a===b)return false;
  this.redo=[];if(a.length+b.length>1000000){this.undo=[];return true;}
  this.undo.push({a,b});while(this.undo.length>40||this.undo.reduce((n,x)=>n+x.a.length+x.b.length,0)>1000000)this.undo.shift();return true;
 }
 step(direction,current){
  const from=direction==='undo'?this.undo:this.redo,to=direction==='undo'?this.redo:this.undo;
  const entry=from.at(-1);if(!entry)return null;
  if(JSON.stringify([...current])!==(direction==='undo'?entry.b:entry.a)){this.undo=[];this.redo=[];return null;}
  from.pop();to.push(entry);return new Map(JSON.parse(direction==='undo'?entry.a:entry.b));
 }
}
