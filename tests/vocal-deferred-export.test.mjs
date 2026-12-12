import assert from 'node:assert/strict';
import test from 'node:test';
import {mountTuningControls} from '../src/vocal-tuning-panel.js';
import {ANALYSIS_VERSION,mapAnalysisToScore} from '../src/vocal-analysis.js';
import {encodePcm16} from '../src/vocal-workflow.js';
import {sha256} from '../src/vocal-project.js';

class Element {
 constructor(){this.children=[];this.dataset={};this.style={};this.attributes={};}
 append(...children){this.children.push(...children);}
 setAttribute(k,v){this.attributes[k]=v;}
 removeAttribute(k){delete this.attributes[k];}
 addEventListener(){}
 pause(){}
 load(){}
}
async function model(t,{hold=null,defer=true}={}){
 const prev=globalThis.document;globalThis.document={createElement:()=>new Element(),createTextNode:s=>s};t.after(()=>{globalThis.document=prev;});
 const host=new Element(),canvas=new Element(),rate=48000,samples=rate;
 const bytes=encodePcm16({rate,channels:1,frames:samples,sample:i=>.1*Math.sin(2*Math.PI*220*i/rate)});
 const exported=encodePcm16({rate,channels:1,frames:samples,sample:i=>.1*Math.sin(2*Math.PI*246.94*i/rate)});
 const digest=await sha256(exported),sourceSha256=await sha256(bytes);
 const plan={duration:960,tempos:[{position:0,bpm:120}],notes:[{position:0,duration:960,tone:57,lyric:'아'}]};
 const observation={version:ANALYSIS_VERSION,sourceSha256,rate,samples,hopMs:10,frames:Array.from({length:100},()=>[220,-.1,.1,.05])};
 const writes=[],saves=[];
 const state=mountTuningControls({host,canvas,professionalDesktop:()=>true,available:()=>true,locked:()=>false,deferRender:()=>defer,repaint(){},geometry(){},setLock(){},
  async request(path,req){
   if(path==='/tune'){
    const raw=await req.body.arrayBuffer(),len=new DataView(raw).getUint32(0,true);
    writes.push(JSON.parse(new TextDecoder().decode(raw.slice(4,4+len))).edits);
    if(writes.length===1&&hold)await hold;
    return new Response(exported);
   }
   assert.equal(path,'/analyze');return Response.json({...observation,sourceSha256:digest});
  },
  async saveTuned(produce,guard){if(guard()){const audio=typeof produce==='function'?await produce():produce;if(guard())saves.push(audio);}}
 });
 state.bind({bytes,plan},observation,mapAnalysisToScore(observation,plan));
 const [panel]=host.children;
 return {state,panel,bytes,exported,writes,saves,bind:()=>state.bind({bytes,plan},observation,mapAnalysisToScore(observation,plan)),save:panel.children[0].children.find(x=>x.dataset?.tuningAction==='save')};
}
test('prepared edits retain history and render once only at explicit output',async t=>{
 const f=await model(t);
 f.state.shift(70);f.state.shift(110);
 assert.equal(f.panel.dataset.tuningState,'dirty');assert.equal(f.save.disabled,false);assert.equal(f.writes.length,0);
 const [a,b]=await Promise.all([f.state.prepareOutput(),f.state.prepareOutput()]);
 assert.equal(a,b);assert.deepEqual(a.bytes,f.exported);assert.equal(f.writes.length,1);assert.equal(f.writes[0][0].edit.center,180);
 assert.equal(f.state.base(),a);assert.equal(f.panel.dataset.tuningState,'ready');
 await f.save.onclick();assert.equal(f.writes.length,1);
});
test('superseded offline work cannot publish or force a replacement render',async t=>{
 let done;const f=await model(t,{hold:new Promise(r=>{done=r;})});
 f.state.shift(90);const stale=f.state.prepareOutput();
 while(!f.writes.length)await new Promise(r=>setImmediate(r));
 f.state.shift(60);done();assert.equal(await stale,null);
 assert.equal(f.writes.length,1);assert.equal(f.state.base(),null);assert.equal(f.panel.dataset.tuningState,'dirty');
 const current=await f.state.prepareOutput();assert.deepEqual(current.bytes,f.exported);assert.equal(f.writes[1][0].edit.center,150);
});
test('a saved prepared edit history without rendered WAV can be exported after restoration',async t=>{
 const f=await model(t);f.state.shift(80);const saved=f.state.snapshot();assert.equal(saved.output,null);
 f.bind();f.state.restore(saved);assert.equal(f.panel.dataset.tuningState,'dirty');assert.equal(f.writes.length,0);
 f.save.onclick();for(let i=0;i<100&&!f.saves.length;i++)await new Promise(r=>setTimeout(r,1));
 assert.equal(f.saves.length,1);assert.equal(f.writes.length,1);assert.equal(f.writes[0][0].edit.center,80);assert.deepEqual(f.saves[0],f.exported);
});
