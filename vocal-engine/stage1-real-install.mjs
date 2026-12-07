// Actual Stage 1 API + pinned official female download + native install/render.
// CI-only; no models or audio distributed, no real profile access.
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,readFile,readdir,rm,lstat,statfs} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {VOICE_CATALOG} from './voice-catalog.mjs';
import {validateRenderedWav} from './wav-gate.mjs';
import {verifyManagedDirecting} from './stage5-real-directing.mjs';
import {validatePlan,STYLES,secondsAt} from '../src/vocal-core.js';
const [renderer,flag]=process.argv.slice(2);
if(process.env.CI!=='true'||flag!=='--ci-stage1-managed-install'||!path.isAbsolute(renderer||''))throw Error('CI-only real install');
const root=await mkdtemp(path.join(tmpdir(),'jwoo-stage1-')),data=path.join(root,'ManagedData'),registry=path.join(root,'models.managed.json'),key=randomBytes(32).toString('hex'),origin='https://j-woo.production-cew.com',host='http://127.0.0.1:19473';
let child,measurementStop=false,measurement=null;
const usage={samples:0,peakLogicalBytes:0,maxSampleGapMs:0,finalLogicalBytes:null,minAvailableBytes:null};
async function logicalBytes(dir){let n=0;for(const e of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);try{if(e.isDirectory())n+=await logicalBytes(p);else if(e.isFile())n+=(await lstat(p)).size;}catch(err){if(err.code!=='ENOENT')throw err;}}return n;}
async function sample(){const n=await logicalBytes(root);usage.peakLogicalBytes=Math.max(usage.peakLogicalBytes,n);usage.samples++;const fs=await statfs(root);const available=Number(fs.bavail)*Number(fs.bsize);if(Number.isSafeInteger(available)&&available>=0)usage.minAvailableBytes=usage.minAvailableBytes===null?available:Math.min(usage.minAvailableBytes,available);return n;}
async function measure(){let previous=Date.now();while(!measurementStop){await sample();const now=Date.now();usage.maxSampleGapMs=Math.max(usage.maxSampleGapMs,now-previous);previous=now;await sleep(250);}}
const req=(route,{method='GET',body,token=key,from=origin}={})=>fetch(host+route,{method,headers:{Origin:from,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(route==='/render'?600000:135000)});
async function launch(){child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{...process.env,JWOO_PORT:'19473',JWOO_ORIGIN:origin,JWOO_VOCAL_KEY:key,JWOO_RENDERER:renderer,JWOO_ENGINE_DATA:data,JWOO_MODELS:registry,JWOO_MANAGED_INSTALL:'1',JWOO_PAIRING:'0'},stdio:['ignore','pipe','pipe']});child.stdout.resume();child.stderr.on('data',b=>process.stderr.write(b));for(let i=0;i<40;i++){if(child.exitCode!==null)throw Error('bridge exited');try{const r=await req('/health');if(r.ok&&(await r.json()).managedInstall)return;}catch{}await sleep(250);}throw Error('bridge startup timeout');}
async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const e=once(child,'exit');child.kill();await e;}child=null;}
async function finish(){for(let i=0;i<1200;i++){const j=(await (await req('/install/status')).json()).job;if(['installed','failed','cancelled'].includes(j.state))return j;await sleep(1000);}throw Error('install timeout');}
try{
 await launch();
 const model=VOICE_CATALOG[0],input={modelId:model.id,accepted:true,termsRevision:model.termsRevision};
 assert.equal((await req('/catalog',{token:null})).status,401);
 assert.equal((await req('/install',{method:'POST',body:input,from:'https://untrusted.invalid'})).status,403);
 assert.equal((await req('/install',{method:'POST',body:{...input,accepted:false}})).status,400);
 assert.equal((await req('/install',{method:'POST',body:{...input,url:'https://untrusted.invalid'}})).status,400);
 assert.equal((await req('/install',{method:'POST',body:{modelId:'aegaeon',accepted:true,termsRevision:'pending-authorized-source'}})).status,409);
 measurement=measure();measurement.catch(()=>{});
 const begin=await req('/install',{method:'POST',body:input});assert.equal(begin.status,202);
 const initial=(await begin.json()).job;assert.equal(initial.total,451343533);
 const job=await finish();assert.equal(job.state,'installed',JSON.stringify(job));assert.equal(job.received,451343533);assert.equal(job.releasedArchiveBytes,model.assets[0].bytes);assert.deepEqual(await readdir(path.join(data,'.install-work')),[]);
 measurementStop=true;await measurement;usage.finalLogicalBytes=await sample();assert.ok(usage.samples>=2&&usage.peakLogicalBytes>=usage.finalLogicalBytes);console.log('JWOO_INSTALL_STORAGE_SAMPLE '+JSON.stringify({...usage,scope:'disposable-profile',sampleIntervalMs:250,peakType:'observed-logical-lower-bound',reserveChanged:false}));
 const found=await (await req('/voices')).json();assert.equal(found.voices.length,1);assert.match(found.voices[0].label,/chiaki/i);assert.equal(found.voices[0].catalogId,model.id,'Native discovery must retain exact versioned catalog identity');assert.equal(found.voices[0].gender,model.gender);
 const r=JSON.parse(await readFile(registry,'utf8'));assert.equal(r.voices[0].archiveSha256,model.assets[0].sha256);assert.equal(r.voices[0].termsRevision,model.termsRevision);
 const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1440,duration:480,tone:64,lyric:'나'}]});
 const rendered=await req('/render',{method:'POST',body:{plan,modelId:found.voices[0].id,style:STYLES.neutral}});assert.equal(rendered.status,200);const wav=validateRenderedWav(Buffer.from(await rendered.arrayBuffer()),secondsAt(plan,1920),secondsAt(plan,1920));
 const before=await readFile(registry);assert.equal((await req('/install',{method:'POST',body:input})).status,202);assert.equal((await finish()).alreadyInstalled,true);assert.deepEqual(await readFile(registry),before);
 await stop();await launch();const restored=await (await req('/voices')).json();assert.deepEqual(restored,found);assert.equal((await (await req('/catalog')).json()).models[0].installed,true);
 console.log(JSON.stringify({status:'PASS_STAGE1_REAL_MANAGED_INSTALL',platform:process.platform,arch:process.arch,bytes:job.received,releasedArchiveBytes:job.releasedArchiveBytes,wavBytes:wav.length,termsGate:true,authGate:true,duplicatePreserved:true,restartDiscovery:true,aegaeonBlockedPendingSource:true,audition:'NOT_VERIFIED',releaseAuthorized:false}));
 if(process.env.JWOO_STAGE3_VOICE_LIFECYCLE==='1'){
  const male=VOICE_CATALOG.find(m=>m.id==='tiger-v106'),maleReq={modelId:male.id,termsRevision:male.termsRevision,accepted:true};
  assert.equal((await req('/install',{method:'POST',body:{...maleReq,accepted:false}})).status,400);
  assert.equal((await req('/install',{method:'POST',body:maleReq})).status,202);
  const maleJob=await finish();assert.equal(maleJob.state,'installed',JSON.stringify(maleJob));
  assert.equal(maleJob.releasedArchiveBytes,male.assets[0].bytes);
  const duo=(await(await req('/voices')).json()).voices;
  assert.equal(duo.length,2);const maleVoice=duo.find(v=>v.catalogId===male.id);
  assert.ok(maleVoice);assert.equal(maleVoice.gender,'남성');assert.equal(maleVoice.usageScope,'private-noncommercial');
  const maleResponse=await req('/render',{method:'POST',body:{plan,modelId:maleVoice.id,style:STYLES.neutral}});
  assert.equal(maleResponse.status,200);
  const maleWav=validateRenderedWav(Buffer.from(await maleResponse.arrayBuffer()),secondsAt(plan,1920),secondsAt(plan,1920));
  assert.notDeepEqual(maleWav,wav);
  if(process.env.JWOO_STAGE54_ANALYSIS==='1'){
   const {verifyActualAnalysis}=await import('./stage54-real-analysis.mjs');
   await verifyActualAnalysis({req,host,key,origin,models:duo});
   if(process.env.JWOO_STAGE54_BROWSER==='1'){
    const {verifyRealAnalysisBrowser}=await import('../tests/vocal-54-real-analysis-browser.mjs');
    await verifyRealAnalysisBrowser({host,key,origin});
   }
  }
  if(process.env.JWOO_STAGE54_TUNING==='1'){
   const {verifyActualTuning}=await import('./stage54-real-tuning.mjs');
   await verifyActualTuning({req,host,key,origin,models:duo});
   if(process.env.JWOO_STAGE54_TUNING_BROWSER==='1'){
    const {verifyRealTuningBrowser}=await import('../tests/vocal-54-real-tuning-browser.mjs');
    await verifyRealTuningBrowser({host,key,origin});
   }
  }
  if(process.env.JWOO_STAGE54_TIMING==='1'){
   const {verifyActualTiming}=await import('./stage54-real-timing.mjs');
   await verifyActualTiming({req,host,key,origin,models:duo});
   if(process.env.JWOO_STAGE54_TIMING_BROWSER==='1'){
    const {verifyRealTimingBrowser}=await import('../tests/vocal-54-real-timing-browser.mjs');
    await verifyRealTimingBrowser({host,key,origin});
   }
  }
  if(process.env.JWOO_STAGE54_TUNING_LAB==='1'){
   const {runTuningLab}=await import('../research/tuning-stage1/run-real.mjs');
   await runTuningLab({root,req,models:duo});
  }
  if(process.env.JWOO_STAGE5_DIRECTING==='1'){
   for(const model of duo)await verifyManagedDirecting({renderer,data,root,model,host,key,origin});
  }
  const maleRegistry=JSON.parse(await readFile(registry,'utf8')).voices.find(v=>v.catalogId===male.id);
  assert.equal(maleRegistry.archiveSha256,male.assets[0].component.sha256);assert.equal(maleRegistry.sourceArchiveSha256,male.assets[0].sha256);
  await stop();await launch();assert.deepEqual((await(await req('/voices')).json()).voices,duo);
  assert.equal((await req('/install/remove',{method:'POST',body:{modelId:male.id,confirmed:true}})).status,202);
  let maleRemoved;for(let i=0;i<300;i++){maleRemoved=(await(await req('/install/status')).json()).job;if(['removed','failed'].includes(maleRemoved.state))break;await sleep(1000);}
  assert.equal(maleRemoved.state,'removed',JSON.stringify(maleRemoved));assert.equal(maleRemoved.cleanup,'BANK_REMOVED');
  // Compare arrays on both sides; the original snapshot is the API envelope.
  assert.deepEqual((await(await req('/voices')).json()).voices,found.voices);
  console.log(JSON.stringify({status:'PASS_STAGE3_REAL_DUAL_VOICE_SAME_SCORE',platform:process.platform,arch:process.arch,femaleBytes:wav.length,maleBytes:maleWav.length,distinct:true,privateNoncommercial:true,managedInstall:true,remove:true,restart:true,audition:'NOT_VERIFIED',releaseAuthorized:false}));
  const bank='bank-'+model.assets[0].sha256;
  assert.equal((await req('/install/remove',{method:'POST',body:{modelId:model.id,confirmed:true},token:null})).status,401);
  assert.equal((await req('/install/remove',{method:'POST',body:{modelId:model.id,confirmed:true},from:'https://untrusted.invalid'})).status,403);
  assert.equal((await req('/install/remove',{method:'POST',body:{modelId:model.id,confirmed:false}})).status,400);
  assert.equal((await req('/install/remove',{method:'POST',body:{modelId:model.id,confirmed:true}})).status,202);
  let removed;for(let i=0;i<300;i++){removed=(await(await req('/install/status')).json()).job;if(['removed','failed'].includes(removed.state))break;await sleep(1000);}
  assert.equal(removed.state,'removed',JSON.stringify(removed));assert.equal(removed.cleanup,'BANK_REMOVED',JSON.stringify(removed));assert.ok(!(await readdir(path.join(data,'Singers'))).includes(bank));
  assert.deepEqual((await(await req('/voices')).json()).voices,[]);assert.equal((await(await req('/catalog')).json()).models[0].installed,false);
  await stop();await launch();assert.deepEqual((await(await req('/voices')).json()).voices,[]);
  console.log('PASS_STAGE3_REAL_MANAGED_REMOVAL platform='+process.platform+' arch='+process.arch+' native=true bankRemoved=true auth=true restart=true aegaeonStillBlocked=true');
 }

}finally{measurementStop=true;await measurement?.catch(()=>{});await stop();await rm(root,{recursive:true,force:true});}
