// Private, disposable CI audio experiment using the existing pinned catalog.
// No voice assets or generated WAVs are uploaded; acoustic quality is human-reviewed.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {VOICE_CATALOG} from '../vocal-engine/voice-catalog.mjs';
import {validatePlan,STYLES} from '../src/vocal-core.js';
import {pronunciationComparison} from '../src/vocal-korean-pronunciation.js';
export async function verifyNativePronunciation(page,mark){
 if(process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.env.JWOO_DESKTOP_NATIVE_PRONUNCIATION!=='1')throw Error('Private hosted pronunciation gate only');
 const model=VOICE_CATALOG.find(m=>m.id==='tiger-v106');
 assert.equal(model.usageScope,'private-noncommercial');
 const json=async(route,body=null,status=200)=>{
  const r=await page.evaluate(async({route,body})=>{
   const reply=await fetch('http://127.0.0.1:19470'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer desktop-window',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(135000)});
   return {status:reply.status,data:await reply.json()};
  },{route,body});
  assert.equal(r.status,status,route);return r.data;
 };
 mark('pronunciation-consent-gate');
 const input={modelId:model.id,termsRevision:model.termsRevision,accepted:true};
 await json('/install',{...input,accepted:false},400);
 mark('pronunciation-install');
 const started=await json('/install',input,202);assert.ok(started.job.jobId);
 let job;
 for(let i=0;i<900;i++){job=(await json('/install/status')).job;if(['installed','failed','cancelled'].includes(job?.state))break;await sleep(1000);}
 assert.equal(job?.state,'installed',String(job?.error||'installation did not finish'));assert.equal(job.received,model.assets[0].bytes);
 const {voices}=await json('/voices'),voice=voices.find(v=>v.catalogId===model.id);
 assert.ok(voice);assert.equal(voice.phonemizer,'diffsinger-dictionary');assert.equal(voice.gender,'남성');
 const plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120}],notes:[
  {position:480,duration:480,tone:48,lyric:'같'},{position:960,duration:480,tone:50,lyric:'이'},
  {position:1920,duration:480,tone:48,lyric:'국'},{position:2400,duration:480,tone:50,lyric:'물'},
  {position:2880,duration:480,tone:48,lyric:'빛'}
 ]});
 const pair=pronunciationComparison(plan,voice);assert.ok(pair.changes.length>=3);
 const results=[];
 for(const [label,p] of [['A',pair.a],['B',pair.b]]){
  mark('pronunciation-render-'+label);
  const observed=await page.evaluate(async({plan,modelId,style})=>{
   const headers={Authorization:'Bearer desktop-window'};
   const r=await fetch('http://127.0.0.1:19470/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan,modelId,style}),signal:AbortSignal.timeout(600000)});
   if(!r.ok)throw Error('render HTTP '+r.status);
   const wav=await r.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',wav)),v=>v.toString(16).padStart(2,'0')).join('');
   const a=await fetch('http://127.0.0.1:19470/analyze',{method:'POST',headers:{...headers,'Content-Type':'audio/wav'},body:wav,signal:AbortSignal.timeout(135000)});
   if(!a.ok)throw Error('analyze HTTP '+a.status);
   const o=await a.json();return {hash,source:o.sourceSha256,rate:o.rate,samples:o.samples,bytes:wav.byteLength,voiced:o.frames.filter(f=>f[0]>0).length};
  },{plan:p,modelId:voice.id,style:STYLES.neutral});
  assert.equal(observed.hash,observed.source);assert.ok(observed.voiced>0&&observed.samples>0&&observed.bytes>44);results.push(observed);
 }
 assert.equal(results[0].rate,results[1].rate);assert.equal(results[0].samples,results[1].samples);
 assert.notEqual(results[0].hash,results[1].hash,'Candidate must produce a distinct native output');
 console.log(JSON.stringify({status:'PASS_DESKTOP_NATIVE_PRONUNCIATION_AB',actualNative:true,model:voice.catalogId,matchedScore:true,sourceExact:true,changes:pair.changes.length,results,humanListening:'NOT_RUN',qualityImproved:'UNKNOWN',releaseAuthorized:false}));
}
