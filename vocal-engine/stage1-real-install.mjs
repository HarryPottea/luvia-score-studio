// Actual Stage 1 API + pinned official female download + native install/render.
// CI-only; no models or audio distributed, no real profile access.
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {VOICE_CATALOG} from './voice-catalog.mjs';
import {validateRenderedWav} from './wav-gate.mjs';
import {validatePlan,STYLES,secondsAt} from '../src/vocal-core.js';
const [renderer,flag]=process.argv.slice(2);
if(process.env.CI!=='true'||flag!=='--ci-stage1-managed-install'||!path.isAbsolute(renderer||''))throw Error('CI-only real install');
const root=await mkdtemp(path.join(tmpdir(),'jwoo-stage1-')),data=path.join(root,'ManagedData'),registry=path.join(root,'models.managed.json'),key=randomBytes(32).toString('hex'),origin='https://j-woo.production-cew.com',host='http://127.0.0.1:19473';
let child;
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
 const begin=await req('/install',{method:'POST',body:input});assert.equal(begin.status,202);
 const initial=(await begin.json()).job;assert.equal(initial.total,451343533);
 const job=await finish();assert.equal(job.state,'installed',JSON.stringify(job));assert.equal(job.received,451343533);assert.equal(job.releasedArchiveBytes,model.assets[0].bytes);assert.deepEqual(await readdir(path.join(data,'.install-work')),[]);
 const found=await (await req('/voices')).json();assert.equal(found.voices.length,1);assert.match(found.voices[0].label,/chiaki/i);assert.equal(found.voices[0].catalogId,model.id,'Native discovery must retain exact versioned catalog identity');assert.equal(found.voices[0].gender,model.gender);
 const r=JSON.parse(await readFile(registry,'utf8'));assert.equal(r.voices[0].archiveSha256,model.assets[0].sha256);assert.equal(r.voices[0].termsRevision,model.termsRevision);
 const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1440,duration:480,tone:64,lyric:'나'}]});
 const rendered=await req('/render',{method:'POST',body:{plan,modelId:found.voices[0].id,style:STYLES.neutral}});assert.equal(rendered.status,200);const wav=validateRenderedWav(Buffer.from(await rendered.arrayBuffer()),secondsAt(plan,1920),secondsAt(plan,1920));
 const before=await readFile(registry);assert.equal((await req('/install',{method:'POST',body:input})).status,202);assert.equal((await finish()).alreadyInstalled,true);assert.deepEqual(await readFile(registry),before);
 await stop();await launch();const restored=await (await req('/voices')).json();assert.deepEqual(restored,found);assert.equal((await (await req('/catalog')).json()).models[0].installed,true);
 console.log(JSON.stringify({status:'PASS_STAGE1_REAL_MANAGED_INSTALL',platform:process.platform,arch:process.arch,bytes:job.received,releasedArchiveBytes:job.releasedArchiveBytes,wavBytes:wav.length,termsGate:true,authGate:true,duplicatePreserved:true,restartDiscovery:true,maleBlockedPendingSource:true,audition:'NOT_VERIFIED',releaseAuthorized:false}));
}finally{await stop();await rm(root,{recursive:true,force:true});}
