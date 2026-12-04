// Stage 1 managed catalog installer. Single server writer; isolated ManagedData.
// Native install/probe in private staging, immutable published banks, registry last.
// No arbitrary source, executable, path, or shell supplied by HTTP clients.
import path from 'node:path';
import {mkdir,readFile,writeFile,rename,rm,lstat,readdir,statfs,mkdtemp,open} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import {execFile} from 'node:child_process';
import {buildUstx,validatePlan,secondsAt,STYLES} from '../src/vocal-core.js';
import {validateRenderedWav} from './wav-gate.mjs';
import {VOICE_CATALOG} from './voice-catalog.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const bankHash=asset=>asset.component?.sha256??asset.sha256;
const validComponent=a=>a.component===undefined||(a.kind==='voice'&&a.component.kind==='tiger-v106'&&a.sha256==='b19d498f46f05f58f049ec2ec0ee2b569a01a4fbda41667922d7c773f1196c19'&&a.bytes===555302285&&a.component.bytes===550048303&&a.component.sha256==='2d02e8151da6f3367c27fcfb53a45ad2b3299c5dbfa66b7ea8240975f8f47afe');
export class InstallError extends Error {constructor(code,status=422){super(code);this.code=code;this.status=status;}}
const fail=(code,status)=>{throw new InstallError(code,status);};
// Retain the conservative workspace reserve until native extraction peaks are measured.
const INSTALL_RESERVE_BYTES=6*1024**3;
export async function inspectInstallStorage(target,archiveBytes,freeSpace=statfs){
 if(!Number.isSafeInteger(archiveBytes)||archiveBytes<0||!Number.isSafeInteger(archiveBytes+INSTALL_RESERVE_BYTES))throw new InstallError('INVALID_CATALOG');
 const requiredBytes=archiveBytes+INSTALL_RESERVE_BYTES;
 try{
  const disk=await freeSpace(target,{bigint:true});
  const integer=v=>typeof v==='bigint'?v:typeof v==='number'&&Number.isSafeInteger(v)?BigInt(v):null;
  const blocks=integer(disk.bavail),size=integer(disk.bsize);
  if(blocks===null||size===null||blocks<0n||size<=0n)throw Error('invalid filesystem counters');
  const available=blocks*size;
  if(available>BigInt(Number.MAX_SAFE_INTEGER))throw Error('filesystem counters out of range');
  const availableBytes=Number(available);
  return {state:availableBytes>=requiredBytes?'sufficient':'insufficient',archiveBytes,reserveBytes:INSTALL_RESERVE_BYTES,requiredBytes,availableBytes,shortfallBytes:Math.max(0,requiredBytes-availableBytes)};
 }catch{return {state:'unknown',archiveBytes,reserveBytes:INSTALL_RESERVE_BYTES,requiredBytes,availableBytes:null,shortfallBytes:null};}
}
const missing=e=>e.code==='ENOENT';
async function exists(p){try{return await lstat(p);}catch(e){if(missing(e))return null;throw e;}}
async function directory(p){await mkdir(p,{recursive:true,mode:0o700});const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())fail('UNSAFE_DIRECTORY');}
async function readRegistry(p){const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.size>1024*1024)fail('INVALID_REGISTRY');const r=JSON.parse(await readFile(p,'utf8'));if(!Array.isArray(r.voices)||r.voices.some(x=>!x||typeof x.id!=='string')||new Set(r.voices.map(x=>x.id)).size!==r.voices.length)fail('INVALID_REGISTRY');return r;}
async function syncedFile(p,content){const f=await open(p,'wx',0o600);try{await f.writeFile(content);await f.sync();}finally{await f.close();}}
async function atomicRegistry(p,r){const tmp=p+'.'+randomUUID()+'.new';try{await syncedFile(tmp,JSON.stringify(r,null,2));await rename(tmp,p);}finally{await rm(tmp,{force:true}).catch(()=>{});}}
function safeHost(u,hosts){return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.some(h=>h.startsWith('.')?u.hostname.endsWith(h):u.hostname===h);}
async function fetchPinned(asset,signal,fetcher){let u=new URL(asset.url);for(let i=0;i<8;i++){if(!safeHost(u,asset.hosts))fail('UNTRUSTED_SOURCE');let r;try{r=await fetcher(u,{redirect:'manual',signal,credentials:'omit',cache:'no-store'});}catch(e){signal.throwIfAborted();fail('NETWORK_ERROR');}if([301,302,303,307,308].includes(r.status)){const n=r.headers.get('location');await r.body?.cancel();if(!n)fail('INVALID_REDIRECT');u=new URL(n,u);continue;}if(!r.ok||r.status!==200||!r.body){await r.body?.cancel();fail(r.status>=500||r.status===429?'NETWORK_ERROR':'SOURCE_UNAVAILABLE');}return r;}fail('REDIRECT_LIMIT');}
async function download(asset,dest,job,signal,fetcher,onProgress){
 for(let attempt=1;attempt<=2;attempt++){
  signal.throwIfAborted();let received=0;const h=createHash('sha256'),deadline=AbortSignal.any([signal,AbortSignal.timeout(900000)]);
  onProgress(0,attempt);
  try{
   const r=await fetchPinned(asset,deadline,fetcher);
   await pipeline(Readable.fromWeb(r.body),new Transform({transform(b,_,cb){received+=b.length;if(received>asset.bytes)return cb(new InstallError('SIZE_MISMATCH'));h.update(b);onProgress(received,attempt);cb(null,b);}}),createWriteStream(dest,{flags:'wx',mode:0o600}),{signal:deadline});
   if(received!==asset.bytes||h.digest('hex')!==asset.sha256)fail('DIGEST_MISMATCH');
   return;
  }catch(e){await rm(dest,{force:true});signal.throwIfAborted();if(e.code==='ENOSPC')fail('DISK_FULL');if(e instanceof InstallError&&e.code!=='NETWORK_ERROR')throw e;if(attempt===2)fail('DOWNLOAD_FAILED');}
 }
}
async function tree(p){const out=[];let total=0;async function walk(dir){for(const ent of await readdir(dir,{withFileTypes:true})){const f=path.join(dir,ent.name),s=await lstat(f);if(s.isSymbolicLink())fail('UNSAFE_BANK');if(s.isDirectory()){await walk(f);continue;}if(!s.isFile())fail('UNSAFE_BANK');total+=s.size;if(total>5*1024**3||out.length>=20000)fail('BANK_LIMIT');const h=createHash('sha256');for await(const c of createReadStream(f))h.update(c);out.push([path.relative(p,f).split(path.sep).join('/'),s.size,h.digest('hex')]);}}const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())fail('UNSAFE_BANK');await walk(p);if(!out.length)fail('EMPTY_BANK');return JSON.stringify(out.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));}
// Existing unregistered bank after a crash: only reuse if byte-identical to a fresh
// verified extraction. Conflicting files are preserved and fail closed.
async function publish(from,to){const present=await exists(to);if(present){if(await tree(from)!==await tree(to))fail('EXISTING_DATA_CONFLICT');return false;}await rename(from,to);return true;}
// Native work runs in disposable staging only. Wait for the OS child to close
// even when abort/timeout fires before the execFile callback's normal exit path.
export async function runInstallCommand(exe,args,{env,timeout,signal}){
 signal.throwIfAborted();
 let child;
 const result=new Promise((resolve,reject)=>{
  child=execFile(exe,args,{env,timeout,signal,killSignal:'SIGKILL',maxBuffer:1024*1024,windowsHide:true},(error,stdout,stderr)=>error?reject(error):resolve({stdout,stderr}));
 });
 // Attach rejection handling immediately; no new workspace can begin before close.
 const settled=result.then(value=>({value}),error=>({error}));
 if(child)await new Promise(resolve=>child.once('close',resolve));
 const outcome=await settled;
 if(outcome.error)throw outcome.error;
 signal.throwIfAborted();
 return outcome.value;
}
export function nativeInstaller(renderer){
 if(!path.isAbsolute(renderer))fail('INVALID_RENDERER');
 return async ({model,archives,profile,workspace,signal,progress})=>{
  const env={...process.env,JWOO_ENGINE_DATA:profile,JWOO_ENGINE_CACHE:path.join(workspace,'cache')};
  const call=async(args,timeout=240000)=>{signal.throwIfAborted();let r;try{r=await runInstallCommand(renderer,args,{env,timeout,signal});}catch{fail('NATIVE_INSTALL_OR_PROBE_FAILED');}signal.throwIfAborted();return r;};
  // Each archive was pinned, downloaded into this job and verified by native extraction.
  // Release its disk allocation before the WAV probe/cache and later publication.
  for(const a of archives.filter(x=>x.asset.kind==='vocoder')){await call(['install-vocoder',a.file]);await rm(a.file);}
  const voice=archives.find(x=>x.asset.kind==='voice');let voiceFile=voice.file;
  if(voice.asset.component){voiceFile=path.join(workspace,'tiger-component.zip');await call(['extract-tiger-voice',voice.file,voiceFile]);await rm(voice.file);}
  await call(['install-voice',voiceFile,bankHash(voice.asset)]);await rm(voiceFile);
  const list=JSON.parse((await call(['list'],120000)).stdout);
  if(list.length!==1||list[0].singerType!=='DiffSinger'||!model.namePattern.test(list[0].name))fail('MODEL_DISCOVERY_FAILED');
  const v=list[0],prefix='bank-'+bankHash(voice.asset);
  if(typeof v.id!=='string'||!v.id.replaceAll('\\','/').startsWith(prefix+'/'))fail('MODEL_DISCOVERY_FAILED');
  progress('probing');
  const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:model.tone,lyric:'빛'},{position:960,duration:480,tone:model.tone+2,lyric:'이'},{position:1440,duration:480,tone:model.tone+4,lyric:'나'}]});
  const input=path.join(workspace,'probe.ustx'),output=path.join(workspace,'probe.wav');
  await writeFile(input,buildUstx(plan,{id:v.id,expressions:[],phonemizer:model.phonemizer},STYLES.neutral),{flag:'wx',mode:0o600});
  await call(['render',input,output],550000);
  const s=await lstat(output);if(!s.isFile()||s.size>160*1024*1024)fail('INVALID_PROBE_WAV');
  const wav=validateRenderedWav(await readFile(output),secondsAt(plan,1920),secondsAt(plan,1920));
  return {id:v.id,label:v.name,expressions:(v.expressions||[]).filter(x=>['pitch','tenc','brec','pexp','vibrato'].includes(x)),probeSha256:digest(wav),releasedArchiveBytes:archives.reduce((n,a)=>n+a.asset.bytes,0)};
 };
}
export async function createInstallManager({data,registry,renderer,catalog=VOICE_CATALOG,fetcher=fetch,installNative,freeSpace=statfs,notify=()=>{}}){
 // A managed profile is a new, explicitly separate namespace. Legacy CLI never writes here.
 if(!path.isAbsolute(data)||!path.isAbsolute(registry)||path.basename(data)!=='ManagedData'||path.basename(registry)!=='models.managed.json'||path.dirname(data)!==path.dirname(registry))fail('MANAGED_PROFILE_REQUIRED');
 await directory(path.dirname(data));await directory(data);await directory(path.join(data,'Singers'));await directory(path.join(data,'Dependencies'));
 const work=path.join(data,'.install-work');await directory(work);
 if(!(await exists(registry))){try{await syncedFile(registry,'{"voices":[]}');}catch(e){if(e.code!=='EEXIST')throw e;}}
 await readRegistry(registry);
 const native=installNative||nativeInstaller(renderer);
 let current=null,controller=null,done=Promise.resolve();
 const active=()=>!!current&&!['installed','failed','cancelled','removed'].includes(current.state);
 const snapshot=()=>current?{...current}:null;
 const set=(state,props={})=>{if(current.state==='cancelling'&&!['cancelled','failed'].includes(state))return;Object.assign(current,{state,...props,updatedAt:new Date().toISOString()});};
 function validate(req){
  if(!req||typeof req!=='object'||Array.isArray(req)||Object.keys(req).sort().join(',')!=='accepted,modelId,termsRevision'||typeof req.modelId!=='string')fail('INVALID_REQUEST',400);
  const model=catalog.find(x=>x.id===req.modelId);if(!model)fail('UNKNOWN_MODEL',404);
  if(model.availability!=='available')fail('SOURCE_NOT_AUTHORIZED',409);
  if(req.accepted!==true||req.termsRevision!==model.termsRevision)fail('TERMS_REQUIRED',400);
  if(!model.assets.length||model.assets.filter(a=>a.kind==='voice').length!==1||model.assets.some(a=>!['voice','vocoder'].includes(a.kind)||!Number.isSafeInteger(a.bytes)||a.bytes<1||a.bytes>2*1024**3||!/^[a-f0-9]{64}$/.test(a.sha256)||!safeHost(new URL(a.url),a.hosts)||!validComponent(a)||(a.kind==='vocoder'&&!/^[a-zA-Z0-9_.-]{1,100}$/.test(a.packageId))))fail('INVALID_CATALOG');
  return model;
 }
 async function list(){const r=await readRegistry(registry);return Promise.all(catalog.map(async m=>{
  const bytes=m.assets.reduce((n,a)=>n+a.bytes,0),installed=r.voices.some(v=>v.catalogId===m.id);
  const newer=m.family&&Number.isSafeInteger(m.releaseOrder)?catalog.filter(v=>v.family===m.family&&v.availability==='available'&&Number.isSafeInteger(v.releaseOrder)&&v.releaseOrder>m.releaseOrder).sort((a,b)=>b.releaseOrder-a.releaseOrder)[0]:null;
  const storage=!installed&&m.availability==='available'?await inspectInstallStorage(data,bytes,freeSpace):null;
  return {id:m.id,label:m.label,gender:m.gender,credit:m.credit,termsUrl:m.termsUrl,termsRevision:m.termsRevision,availability:m.availability,bytes,installed,storage,usageScope:m.usageScope||null,characterTermsUrl:m.characterTermsUrl||null,version:m.version||null,updateId:installed&&newer&&!r.voices.some(v=>v.catalogId===newer.id)?newer.id:null,removable:installed&&m.assets.some(a=>a.kind==='voice')};
 }));}
 function start(req){
  if(active())fail('INSTALL_BUSY',409);
  const model=validate(req);
  controller=new AbortController();const signal=controller.signal;
  current={jobId:randomUUID(),operation:'install',modelId:model.id,termsRevision:model.termsRevision,state:'queued',received:0,total:model.assets.reduce((n,a)=>n+a.bytes,0),attempt:0,error:null,createdAt:new Date().toISOString()};
  done=execute(model,signal);return snapshot();
 }
 async function execute(model,signal){
  let workspace;let committed=false,terminal=null;
  const finish=(state,props)=>{terminal={state,props};};
  try{
   const before=await readRegistry(registry);
   const old=before.voices.find(v=>v.catalogId===model.id);
   signal.throwIfAborted();
   if(old){const bank=path.join(data,'Singers','bank-'+bankHash(model.assets.find(a=>a.kind==='voice')));if(!(await exists(bank))?.isDirectory())fail('REGISTERED_BANK_MISSING');signal.throwIfAborted();finish('installed',{received:current.total,alreadyInstalled:true});return;}
   signal.throwIfAborted();
   const storage=await inspectInstallStorage(data,current.total,freeSpace);
   signal.throwIfAborted();
   set('queued',{storage});
   if(storage.state==='unknown')fail('STORAGE_CHECK_FAILED');
   if(storage.state==='insufficient')fail('DISK_FULL');
   workspace=await mkdtemp(path.join(work,'job-'));
   const profile=path.join(workspace,'profile');await directory(profile);
   const archives=[];let completed=0;
   for(const [i,asset] of model.assets.entries()){
    const file=path.join(workspace,'asset-'+i+(asset.kind==='voice'?'.zip':'.oudep'));
    set('downloading',{received:completed});
    await download(asset,file,current,signal,fetcher,(n,attempt)=>set('downloading',{received:completed+n,attempt}));
    completed+=asset.bytes;archives.push({asset,file});
   }
   set('installing',{received:completed});
   const result=await native({model,archives,profile,workspace,signal,progress:s=>set(s)});
   signal.throwIfAborted();
   const voice=model.assets.find(a=>a.kind==='voice'),bank='bank-'+bankHash(voice);
   if(typeof result.id!=='string'||!result.id.replaceAll('\\','/').startsWith(bank+'/')||!result.label||!/^[a-f0-9]{64}$/.test(result.probeSha256))fail('INVALID_NATIVE_RESULT');
   const latest=await readRegistry(registry);
   if(JSON.stringify(latest)!==JSON.stringify(before))fail('REGISTRY_CHANGED');
   if(latest.voices.some(v=>v.id===result.id||v.catalogId===model.id))fail('DUPLICATE_MODEL');
   // All expensive work is complete before publication; cancellation ends here.
   set('committing');signal.throwIfAborted();
   for(const asset of model.assets.filter(a=>a.kind==='vocoder')){
    const rel=path.join('Dependencies',asset.packageId),to=path.join(data,rel);
    await publish(path.join(profile,rel),to);
   }
   const rel=path.join('Singers',bank),to=path.join(data,rel);
   await publish(path.join(profile,rel),to);
   const bankTreeSha256=digest(await tree(to));
   latest.voices.push({id:result.id,label:result.label,gender:model.gender,credit:model.credit,termsUrl:model.termsUrl,korean:true,usageAccepted:true,phonemizer:model.phonemizer,expressions:result.expressions||[],catalogId:model.id,archiveSha256:bankHash(voice),...(voice.component?{sourceArchiveSha256:voice.sha256}:{}),...(model.usageScope?{usageScope:model.usageScope}:{}),bankTreeSha256,termsRevision:model.termsRevision,acceptedAt:current.createdAt,renderProbe:{status:'WAV_GATE_PASS',sha256:result.probeSha256,pronunciation:'NOT_VERIFIED'}});
   await atomicRegistry(registry,latest);committed=true;
   finish('installed',{received:current.total,alreadyInstalled:false,...(result.releasedArchiveBytes===current.total?{releasedArchiveBytes:result.releasedArchiveBytes}:{})});
   try{notify();}catch{}
  }catch(e){
   // Do not delete previously present data or an ambiguous published bank.
   // New orphan banks can be reused only after a fresh pinned install and byte comparison.
   if(!committed)finish(signal.aborted?'cancelled':'failed',{error:signal.aborted?'CANCELLED':e instanceof InstallError?e.code:e.code==='ENOSPC'?'DISK_FULL':'INSTALL_FAILED',...(e.code==='ENOSPC'?{storage:null}:{} )});
  }finally{
   // Publish terminal status only after staging cleanup has settled; prevents a
   // retry or render from racing the previous job's workspace teardown.
   if(workspace)await rm(workspace,{recursive:true,force:true}).catch(()=>{});
   if(terminal){if(signal.aborted&&!committed) set('cancelled',{error:'CANCELLED'});else set(terminal.state,terminal.props);}
  }
 }
 function cancel(jobId){if(!current||jobId!==current.jobId)fail('UNKNOWN_JOB',404);if(!active()||current.operation==='remove'||current.state==='committing')fail('NOT_CANCELLABLE',409);controller.abort();set('cancelling');return snapshot();}
 function retry(jobId){if(!current||jobId!==current.jobId)fail('UNKNOWN_JOB',404);if(current.operation==='remove'||!['failed','cancelled'].includes(current.state))fail('NOT_RETRYABLE',409);return start({modelId:current.modelId,termsRevision:current.termsRevision,accepted:true});}
 // Explicit removal of a versioned, catalog-owned bank only. Registry first:
 // a crash or failed cleanup leaves an unregistered bank, never a broken active
 // reference. Existing legacy/modified banks and shared dependencies are preserved.
 function remove(req){
  if(active())fail('INSTALL_BUSY',409);
  if(!req||Object.keys(req).sort().join(',')!=='confirmed,modelId'||req.confirmed!==true||typeof req.modelId!=='string')fail('INVALID_REQUEST',400);
  const model=catalog.find(x=>x.id===req.modelId),asset=model?.assets.find(a=>a.kind==='voice');
  if(!model||!asset||!/^[a-f0-9]{64}$/.test(asset.sha256))fail('UNKNOWN_MODEL',404);
  current={jobId:randomUUID(),operation:'remove',modelId:model.id,termsRevision:model.termsRevision,state:'removing',received:0,total:0,attempt:0,error:null,createdAt:new Date().toISOString()};
  controller=null;done=removeBank(model,asset);return snapshot();
 }
 async function removeBank(model,asset){
  let deregistered=false;
  try{
   const r=await readRegistry(registry),v=r.voices.find(x=>x.catalogId===model.id),bank='bank-'+bankHash(asset);
   if(!v||v.archiveSha256!==bankHash(asset)||!v.id.replaceAll('\\','/').startsWith(bank+'/'))fail('REGISTERED_BANK_MISMATCH');
   const target=path.join(data,'Singers',bank),present=await exists(target);
   const shared=r.voices.some(x=>x!==v&&(x.archiveSha256===bankHash(asset)||x.id.replaceAll('\\','/').startsWith(bank+'/')));
   // Fingerprint only immutable banks installed by this manager; never remove
   // unknown or modified files. Older registrations can be removed without
   // claiming physical deletion.
   let cleanup=shared?'SHARED_BANK_PRESERVED':!present?'BANK_ALREADY_ABSENT':'UNVERIFIED_BANK_PRESERVED';
   const verified=!shared&&present?.isDirectory()&&!present.isSymbolicLink()&&/^[a-f0-9]{64}$/.test(v.bankTreeSha256||'')&&digest(await tree(target))===v.bankTreeSha256;
   r.voices=r.voices.filter(x=>x!==v);await atomicRegistry(registry,r);deregistered=true;try{notify();}catch{}
   if(verified){
    // Move the exact bank into a private isolated removal area before deleting.
    // Verify again after move; if changed or cleanup fails, preserve the remainder.
    const retired=path.join(data,'.removed-banks');await directory(retired);
    const isolated=path.join(retired,bank+'-'+randomUUID());await rename(target,isolated);
    if(digest(await tree(isolated))===v.bankTreeSha256){await rm(isolated,{recursive:true});cleanup='BANK_REMOVED';}
    else cleanup='MODIFIED_BANK_PRESERVED';
   }
   set('removed',{cleanup,dependenciesPreserved:true});
  }catch(e){
   if(deregistered)set('removed',{cleanup:'CLEANUP_UNCONFIRMED',dependenciesPreserved:true});
   else set('failed',{error:e instanceof InstallError?e.code:'REMOVE_FAILED'});
  }
 }
 return {list,start,cancel,retry,remove,status:snapshot,busy:active,wait:()=>done};
}
