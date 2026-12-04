import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createInstallManager,inspectInstallStorage,runInstallCommand} from '../vocal-engine/install-manager.mjs';
const body=Buffer.from('synthetic male archive'),dep=Buffer.from('synthetic dependency');
const hash=b=>createHash('sha256').update(b).digest('hex');
const model={id:'fixture-male',label:'Synthetic male',gender:'남성',credit:'Fixture',termsUrl:'https://fixture.invalid/terms',termsRevision:'r1',availability:'available',namePattern:/fixture/,phonemizer:'korean-g2p',tone:48,assets:[{kind:'vocoder',packageId:'fixture-vocoder',url:'https://fixture.invalid/dependency',hosts:['fixture.invalid'],bytes:dep.length,sha256:hash(dep)},{kind:'voice',url:'https://fixture.invalid/voice',hosts:['fixture.invalid'],bytes:body.length,sha256:hash(body)}]};
const req={modelId:model.id,termsRevision:'r1',accepted:true};
test('managed install failure gates and male/dependency provider contract (synthetic fixtures)',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'jwoo-manager-')),data=path.join(root,'ManagedData'),registry=path.join(root,'models.managed.json');
 let mode='ok',calls=0,notify=0;
 const fetcher=async(u)=>{calls++;const payload=u.pathname==='/dependency'?dep:body;if(mode==='redirect')return new Response(null,{status:302,headers:{location:'https://evil.invalid/asset'}});if(mode==='digest')return new Response(Buffer.alloc(payload.length,1));if(mode==='network')throw Error('offline');if(mode==='cancel')return new Response(new ReadableStream({start(c){c.enqueue(payload.subarray(0,1));}}));return new Response(payload);};
 const installNative=async({profile,progress,signal})=>{signal.throwIfAborted();const bank=path.join(profile,'Singers','bank-'+hash(body)),vocoder=path.join(profile,'Dependencies','fixture-vocoder');await mkdir(bank,{recursive:true});await mkdir(vocoder,{recursive:true});await writeFile(path.join(bank,'voice.bin'),body);await writeFile(path.join(vocoder,'vocoder.bin'),dep);progress('probing');if(mode==='probe')throw Error('bad probe');return {id:'bank-'+hash(body)+'/Fixture',label:'fixture',expressions:[],probeSha256:hash(body)};};
 const options={data,registry,catalog:[model],fetcher,installNative,freeSpace:async()=>{if(mode==='statfs-error')throw Error('filesystem unavailable');return {bavail:mode==='disk'?0:10000000,bsize:4096};},notify:()=>notify++};
 try{
  const m=await createInstallManager(options),initial=await readFile(registry);
  assert.throws(()=>m.start({...req,accepted:false}),/TERMS_REQUIRED/);
  assert.throws(()=>m.start({...req,termsRevision:'old'}),/TERMS_REQUIRED/);
  assert.throws(()=>m.start({...req,url:'https://evil.invalid'}),/INVALID_REQUEST/);
  for(const [failure,code] of [['disk','DISK_FULL'],['statfs-error','STORAGE_CHECK_FAILED'],['redirect','UNTRUSTED_SOURCE'],['digest','DIGEST_MISMATCH'],['network','DOWNLOAD_FAILED'],['probe','INSTALL_FAILED']]){
   mode=failure;m.start(req);await m.wait();assert.equal(m.status().state,'failed');assert.equal(m.status().error,code);if(failure==='disk'||failure==='statfs-error'){assert.equal(m.status().storage.state,failure==='disk'?'insufficient':'unknown');assert.equal(calls,0);assert.deepEqual((await m.list())[0].storage,m.status().storage);}assert.deepEqual(await readFile(registry),initial);assert.deepEqual(await readdir(path.join(data,'Singers')),[]);
  }
  mode='cancel';const j=m.start(req);assert.throws(()=>m.start(req),/INSTALL_BUSY/);for(let i=0;i<200&&m.status().received===0;i++)await sleep(10);assert.equal(m.status().state,'downloading');assert.ok(m.status().received>0);m.cancel(j.jobId);await m.wait();assert.equal(m.status().state,'cancelled');assert.equal(m.busy(),false);assert.deepEqual(await readdir(path.join(data,'.install-work')),[]);assert.deepEqual(await readFile(registry),initial);
  // Simulate an orphan from an interrupted publication: no registry entry and exact native bytes.
  const orphan=path.join(data,'Singers','bank-'+hash(body));await mkdir(orphan);await writeFile(path.join(orphan,'voice.bin'),body);
  const d=path.join(data,'Dependencies','fixture-vocoder');await mkdir(d);await writeFile(path.join(d,'vocoder.bin'),Buffer.from('foreign'));
  mode='ok';m.retry(j.jobId);await m.wait();assert.equal(m.status().error,'EXISTING_DATA_CONFLICT');assert.deepEqual(await readFile(path.join(d,'vocoder.bin')),Buffer.from('foreign'));assert.deepEqual(await readFile(registry),initial);
  // Fixture operator replaces deliberately conflicting dependency; real installer never overwrites.
  await writeFile(path.join(d,'vocoder.bin'),dep);
  m.retry(m.status().jobId);await m.wait();assert.equal(m.status().state,'installed');assert.equal(notify,1);assert.equal((await m.list())[0].installed,true);
  const saved=await readFile(registry),n=calls;m.start(req);await m.wait();assert.equal(m.status().alreadyInstalled,true);assert.equal(calls,n);assert.deepEqual(await readFile(registry),saved);
  const restored=await createInstallManager(options);assert.equal((await restored.list())[0].installed,true);assert.deepEqual(await readFile(path.join(orphan,'voice.bin')),body);assert.deepEqual(await readFile(path.join(d,'vocoder.bin')),dep);
  console.log('PASS_STAGE1_SYNTHETIC_PROVIDER failureGates=true retry=true conflictPreserved=true orphanReuse=true dependency=true duplicate=true restart=true');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('storage preflight uses actual target and exact available block count; unknown is not disk full',async()=>{
 const target='/fixture/ManagedData',archiveBytes=451343533,reserve=6*1024**3,required=archiveBytes+reserve;
 const inspect=async(bavail,bsize)=>inspectInstallStorage(target,archiveBytes,async(p,options)=>{assert.equal(p,target);assert.deepEqual(options,{bigint:true});return {bavail,bsize,bfree:999999999999n};});
 assert.deepEqual(await inspect(BigInt(required),1n),{state:'sufficient',archiveBytes,reserveBytes:reserve,requiredBytes:required,availableBytes:required,shortfallBytes:0});
 assert.deepEqual(await inspect(BigInt(required-1),1n),{state:'insufficient',archiveBytes,reserveBytes:reserve,requiredBytes:required,availableBytes:required-1,shortfallBytes:1});
 for(const result of [await inspect(-1n,4096n),await inspect(1n,0n),await inspect(undefined,4096n),await inspect(Number.MAX_SAFE_INTEGER,4096),await inspectInstallStorage(target,archiveBytes,async()=>{throw Error('denied');})]){
  assert.equal(result.state,'unknown');assert.equal(result.availableBytes,null);assert.equal(result.shortfallBytes,null);
 }
 assert.equal((await inspect(10000000,4096)).state,'sufficient');
});

test('native command waits for exit and aborts a disposable child, without automatic retry',async()=>{
 const normal=new AbortController();
 const result=await runInstallCommand(process.execPath,['-e','process.stdout.write("ready")'],{env:process.env,timeout:10000,signal:normal.signal});
 assert.equal(result.stdout,'ready');
 const abort=new AbortController();
 const pending=runInstallCommand(process.execPath,['-e','setInterval(()=>{},1000)'],{env:process.env,timeout:10000,signal:abort.signal});
 const timer=setTimeout(()=>abort.abort(),100);
 try{await assert.rejects(pending,e=>e.name==='AbortError'||e.code==='ABORT_ERR');}finally{clearTimeout(timer);}
 await assert.rejects(runInstallCommand(process.execPath,['-e','process.exit(0)'],{env:process.env,timeout:10000,signal:abort.signal}),e=>e.name==='AbortError');
});

test('versioned voice lifecycle: Windows separator normalization, install next before remove old, immutable deletion and modified bank preservation',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'jwoo-lifecycle-')),data=path.join(root,'ManagedData'),registry=path.join(root,'models.managed.json');
 const nextBody=Buffer.from('synthetic next version'),next={...model,id:'fixture-male-v2',family:'fixture',version:'2',releaseOrder:2,termsRevision:'r2',assets:[model.assets[0],{...model.assets[1],url:'https://fixture.invalid/voice-v2',bytes:nextBody.length,sha256:hash(nextBody)}]};
 const old={...model,family:'fixture',version:'1',releaseOrder:1};
 const payloads={'/voice':body,'/voice-v2':nextBody,'/dependency':dep};
 const installNative=async({model:m,profile})=>{const a=m.assets.find(a=>a.kind==='voice'),bank=path.join(profile,'Singers','bank-'+a.sha256),d=path.join(profile,'Dependencies','fixture-vocoder');await mkdir(bank,{recursive:true});await mkdir(d,{recursive:true});await writeFile(path.join(bank,'voice.bin'),payloads[new URL(a.url).pathname]);await writeFile(path.join(d,'vocoder.bin'),dep);return {id:'bank-'+a.sha256+(m.releaseOrder===1?'\\Fixture':'/Fixture'),label:'fixture',expressions:[],probeSha256:a.sha256};};
 const options={data,registry,catalog:[old,next],fetcher:async u=>new Response(payloads[u.pathname]),installNative,freeSpace:async()=>({bavail:10000000,bsize:4096})};
 const oldDir=path.join(data,'Singers','bank-'+hash(body)),newDir=path.join(data,'Singers','bank-'+hash(nextBody));
 try{
  const m=await createInstallManager(options);m.start(req);await m.wait();assert.equal(m.status().state,'installed');assert.equal((await m.list())[0].updateId,next.id);
  assert.throws(()=>m.remove({modelId:old.id,confirmed:false}),/INVALID_REQUEST/);assert.throws(()=>m.remove({modelId:'../outside',confirmed:true}),/UNKNOWN_MODEL/);
  assert.throws(()=>m.start({...req,modelId:next.id}),/TERMS_REQUIRED/);
  m.start({modelId:next.id,termsRevision:'r2',accepted:true});await m.wait();assert.equal(m.status().state,'installed');assert.equal((await m.list())[0].updateId,null);assert.deepEqual(await readFile(path.join(oldDir,'voice.bin')),body);
  const j=m.remove({modelId:old.id,confirmed:true});assert.throws(()=>m.start(req),/INSTALL_BUSY/);assert.throws(()=>m.cancel(j.jobId),/NOT_CANCELLABLE/);await m.wait();assert.equal(m.status().state,'removed');assert.equal(m.status().cleanup,'BANK_REMOVED');await assert.rejects(readFile(path.join(oldDir,'voice.bin')),e=>e.code==='ENOENT');assert.deepEqual(await readFile(path.join(newDir,'voice.bin')),nextBody);
  assert.deepEqual(await readFile(path.join(data,'Dependencies','fixture-vocoder','vocoder.bin')),dep);
  assert.throws(()=>m.retry(j.jobId),/NOT_RETRYABLE/);
  const restored=await createInstallManager(options);assert.equal((await restored.list())[0].installed,false);assert.equal((await restored.list())[1].installed,true);
  await writeFile(path.join(newDir,'user-note.txt'),'keep');restored.remove({modelId:next.id,confirmed:true});await restored.wait();assert.equal(restored.status().state,'removed');assert.equal(restored.status().cleanup,'UNVERIFIED_BANK_PRESERVED');assert.equal(await readFile(path.join(newDir,'user-note.txt'),'utf8'),'keep');assert.equal((await restored.list())[1].installed,false);
  assert.deepEqual(JSON.parse(await readFile(registry,'utf8')).voices,[]);
  console.log('PASS_STAGE3_VOICE_LIFECYCLE_SYNTHETIC sideBySide=true explicitConsent=true exactBankRemoved=true modifiedPreserved=true dependencyPreserved=true restart=true');
 }finally{await rm(root,{recursive:true,force:true});}
});
