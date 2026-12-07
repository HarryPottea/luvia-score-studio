// Hosted CI only, actual installed desktop bootstrap and real native render.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile,writeFile,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createSessionStore} from './session-store.mjs';
import {validateRenderedWav} from './wav-gate.mjs';
import {validatePlan,STYLES,secondsAt} from '../src/vocal-core.js';
import {VOICE_CATALOG} from './voice-catalog.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function prepareIntegration(root){
 if(process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.argv[2]!=='--ci-package-probe'||path.basename(root)!=='profile')throw Error('Hosted CI integration only');
 const receipt=path.join(root,'e2e-receipt.json'),tokenFile=path.join(root,'e2e-test-token');
 let prior=null;
 try{prior=JSON.parse(await readFile(receipt,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const sessionFile=path.join(root,'browser-session.json');
 const store=await createSessionStore(sessionFile);
 const token=prior?await readFile(tokenFile,'utf8'):await store.issue();
 if(!store.matches(token))throw Error('CI session mismatch');
 if(!prior)await writeFile(tokenFile,token,{flag:'wx',mode:0o600});
 return {async run({origin,port,bridge}){
 let step='auth-gates';try{
  const host='http://127.0.0.1:'+port;
  const req=(route,{method='GET',body,auth=token,from=origin}={})=>fetch(host+route,{method,headers:{Origin:from,...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(route==='/render'?600000:135000)});
  const json=async(route,opts,status=200)=>{const r=await req(route,opts);assert.equal(r.status,status,route);return r.json();};
  assert.equal((await req('/catalog',{auth:null})).status,401);
  assert.equal((await req('/catalog',{from:'https://untrusted.invalid'})).status,403);
  assert.equal((await req('/session',{auth:'0'.repeat(64)})).status,401);
  const session=await json('/session');assert.equal(session.authorized,true);
  assert.ok(!(await readFile(sessionFile,'utf8')).includes(token));
  const model=VOICE_CATALOG[0],input={modelId:model.id,termsRevision:model.termsRevision,accepted:true};
  const registry=path.join(root,'models.managed.json');
  async function render(voice){const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1440,duration:480,tone:64,lyric:'나'}]});const r=await req('/render',{method:'POST',body:{plan,modelId:voice.id,style:STYLES.neutral}});assert.equal(r.status,200);const wav=validateRenderedWav(Buffer.from(await r.arrayBuffer()),secondsAt(plan,1920),secondsAt(plan,1920));
   step='installed-analysis';const analyze=auth=>fetch(host+'/analyze',{method:'POST',headers:{Origin:origin,...(auth?{Authorization:'Bearer '+auth}:{}),'Content-Type':'audio/wav'},body:wav,signal:AbortSignal.timeout(135000)});
   assert.equal((await analyze(null)).status,401);const a=await analyze(token);assert.equal(a.status,200);const observed=await a.json();assert.equal(observed.sourceSha256,sha(wav));assert.ok(observed.frames.some(f=>f[0]>0),'Installed WORLD must detect voiced audio');assert.ok(observed.samples>0);
   console.log(JSON.stringify({status:'PASS_JWOO54_INSTALLED_ANALYZER',platform:process.platform,arch:process.arch,actualNative:true,sourceExact:true,auth:true,frames:observed.frames.length,audition:'NOT_RUN'}));return wav;}
  if(!prior){
   step='initial-catalog';const cat=await json('/catalog');assert.equal(cat.models.find(m=>m.id===model.id).installed,false);
   step='consent-gate';assert.equal((await req('/install',{method:'POST',body:{...input,accepted:false}})).status,400);
   assert.equal((await req('/install',{method:'POST',body:{modelId:'aegaeon',accepted:true,termsRevision:'pending-authorized-source'}})).status,409);
   step='start-install';const started=await json('/install',{method:'POST',body:input},202);assert.ok(started.job.jobId);
   step='wait-install';let job;for(let i=0;i<1800;i++){job=(await json('/install/status')).job;if(['installed','failed','cancelled'].includes(job.state))break;await sleep(1000);}
   if(job?.state!=='installed'){const error=Error('Installation did not complete');error.jwooInstallError=typeof job?.error==='string'&&/^[A-Z0-9_]{1,80}$/.test(job.error)?job.error:null;throw error;}assert.equal(job.received,model.assets[0].bytes);
   step='installed-discovery';const voices=(await json('/voices')).voices;assert.equal(voices.length,1);step='catalog-identity';assert.equal(voices[0].catalogId,model.id);assert.equal(voices[0].gender,model.gender);const installed=(await json('/catalog')).models.find(m=>m.id===model.id);assert.equal(installed.installed,true);assert.equal(installed.id,voices[0].catalogId);
   step='first-render';const wav=await render(voices[0]),reg=await readFile(registry);
   step='first-receipt';
   await writeFile(receipt,JSON.stringify({instanceId:session.instanceId,voiceId:voices[0].id,registryHash:sha(reg),wavBytes:wav.length}),{flag:'wx',mode:0o600});
   console.log(JSON.stringify({status:'PASS_STAGE5_INSTALLED_NATIVE_FIRST_RUN',bytes:job.received,wavBytes:wav.length,catalogId:voices[0].catalogId,session:true,consentGate:true,actualNative:true,osPrompt:'NOT_TESTED',releaseAuthorized:false}));
  }else{
   step='restart-identity';assert.notEqual(session.instanceId,prior.instanceId);
   assert.equal(sha(await readFile(registry)),prior.registryHash);
   const cat=await json('/catalog');assert.equal(cat.models.find(m=>m.id===model.id).installed,true);
   const voices=(await json('/voices')).voices;assert.equal(voices.length,1);assert.equal(voices[0].id,prior.voiceId);
   step='second-render';const wav=await render(voices[0]);assert.equal(wav.length,prior.wavBytes);
   step='revoke';assert.equal((await json('/disconnect',{method:'POST'})).revoked,true);
   for(const route of ['/session','/catalog','/voices'])assert.equal((await req(route)).status,401);
   assert.equal((await req('/install',{method:'POST',body:input})).status,401);
   assert.equal(sha(await readFile(registry)),prior.registryHash);
   assert.equal(JSON.parse(await readFile(sessionFile,'utf8')),null);
   const persisted=await createSessionStore(sessionFile);assert.ok(!persisted.matches(token));
   await writeFile(path.join(root,'e2e-final.json'),JSON.stringify({status:'PASS_STAGE5_INSTALLED_NATIVE_E2E',restarted:true,renderedAgain:true,revoked:true,registryPreserved:true,osPrompt:'NOT_TESTED',releaseAuthorized:false}),{flag:'wx',mode:0o600});
   console.log(JSON.stringify({status:'PASS_STAGE5_INSTALLED_NATIVE_E2E',restart:true,session:true,revocation:true,actualNative:true,registryPreserved:true,wavBytes:wav.length,osPrompt:'NOT_TESTED',releaseAuthorized:false}));
  }
 }catch(e){e.jwooStep=step;throw e;}
 }};
}
