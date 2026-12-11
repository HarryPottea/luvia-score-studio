import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createPcmPreview} from '../src/vocal-pcm-preview.js';
import {encodePcm16} from '../src/vocal-workflow.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';

const epoch='ab13d0e0-a1b0-42c4-bc79-ec637dca0275';
const sha='f'.repeat(64),rate=48000,frames=48000;
const source={bytes:encodePcm16({rate,channels:1,frames,sample:()=>0}),
 plan:{duration:960,tempos:[{position:0,bpm:120}],notes:[{position:0,duration:960,tone:57,lyric:'아'}]}};
const analysis={version:ANALYSIS_VERSION,sourceSha256:sha,rate,samples:frames,hopMs:10,frames:Array.from({length:100},()=>[220,-.15,.15,.1])};
function fixture(wrong=false){
 let cursor=0,wire=0;const requests=[],messages=[],errors=[],metrics=[];
 const port={onmessage:null,postMessage:m=>messages.push(m),close(){this.closed=true;}};
 const preview=createPcmPreview({source,analysis,context:{sampleRate:rate},urgentRefill:true,
  prepare:()=>Promise.resolve(),makeNode:id=>{assert.equal(id,epoch);return {port,connect(){},disconnect(){}};},
  onError:e=>errors.push(e.message),onMetrics:m=>metrics.push(m),
  request:async(url,{body})=>{
   if(url.endsWith('/open'))return Response.json({epoch,frames,rate,sourceSha:sha});
   if(url.endsWith('/close')){requests.push({close:JSON.parse(body)});return Response.json({});}
   const p=JSON.parse(body),length=Math.min(p.blocks*128,frames-cursor);
   requests.push(p);if(p.edit)wire=p.edit.revision;
   const headers={'x-jwoo-epoch':wrong?'wrong':epoch,'x-jwoo-start':String(cursor),'x-jwoo-revision':String(wire),'content-length':String(length*4)};
   cursor+=length;return new Response(new ArrayBuffer(length*4),{headers});
  }});
 return {preview,port,requests,messages,errors,metrics};
}
test('a pending edit can consume the first freed quantum, with only the latest revision',async()=>{
 const {preview,port,requests,messages,errors,metrics}=fixture();
 try{
  assert.equal(await preview.start(),true);await tick();
  assert.deepEqual(requests.map(p=>p.blocks),[8,4]);assert.equal(messages.at(-1).type,'start');
  assert.equal(preview.update([{index:0,edit:{center:45}}]),true);
  assert.equal(preview.update([{index:0,edit:{center:200}}]),true);
  assert.equal(requests.length,2);
  port.onmessage({data:{type:'clock',epoch,read:128}});await tick();
  assert.equal(requests[2].blocks,1);assert.equal(requests[2].edit.revision,2);
  assert.equal(Math.max(...requests[2].edit.cents),200);
  assert.equal(messages.at(-1).start,1536);
  assert.deepEqual(errors,[]);
 }finally{await preview.close();}
 assert.deepEqual(requests.at(-1),{close:{epoch}});
 assert.equal(port.closed,true);assert.equal(metrics.at(-1).pulls,3);
});
test('bad PCM response identity retires the prepared epoch instead of enqueueing audio',async()=>{
 const {preview,requests,messages,errors}=fixture(true);
 await preview.start();await tick();await preview.close();
 assert.equal(errors.length,1);assert.equal(messages.length,0);
 assert.deepEqual(requests.at(-1),{close:{epoch}});
});
