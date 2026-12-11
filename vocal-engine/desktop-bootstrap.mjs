// Stable packaged bootstrap, selects only verified full engine slots.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {mkdir,mkdtemp,rm,readFile,realpath,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {createUpdater,TARGET} from './engine-updater.mjs';
import {UPDATE_PUBLIC_KEY,UPDATE_ORIGIN} from './update-policy.mjs';
const base=path.dirname(path.dirname(fileURLToPath(import.meta.url))),win=process.platform==='win32';
const ci=process.argv[2]==='--ci-package-probe';
const preparedDev=!ci&&process.env.JWOO_DESKTOP_DEV_PREPARED==='1'&&/^[a-f0-9]{64}$/.test(process.env.JWOO_STUDIO_LAUNCH_TOKEN||'');
const profile=win?path.join(process.env.LOCALAPPDATA||'', 'J-WOO Vocal Engine 5.1'):path.join(homedir(),'Library','Application Support','J-WOO Vocal Engine 5.1');
const node=p=>path.join(p,'runtime',win?'node.exe':'node'),renderer=p=>path.join(p,'engine',win?'JwooRender.exe':'JwooRender');
const cleanEnv=()=>{const e={...process.env};delete e.NODE_OPTIONS;delete e.NODE_PATH;return e;};
async function probe(payload){
 const temp=await mkdtemp(path.join(profile,'update-probe-'));
 try{
  for(const [exe,args] of [[node(payload),['--check',path.join(payload,'vocal-engine','desktop-entry.mjs')]],[renderer(payload),['list']]]){
   const child=spawn(exe,args,{env:{...cleanEnv(),JWOO_ENGINE_DATA:temp,JWOO_ENGINE_CACHE:path.join(temp,'cache')},stdio:['ignore','ignore','ignore'],windowsHide:true});
   const t=setTimeout(()=>child.kill(),120000);try{const [code]=await once(child,'exit');if(code!==0)return false;}finally{clearTimeout(t);}
  }
  return true;
 }catch{return false;}finally{await rm(temp,{recursive:true,force:true});}
}
async function fetchBounded(url,limit){const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),credentials:'omit',cache:'no-store'});if(!r.ok||!r.body)throw Error('UPDATE_UNAVAILABLE');let n=0;const a=[];for await(const b of r.body){n+=b.length;if(n>limit)throw Error('UPDATE_METADATA_TOO_LARGE');a.push(Buffer.from(b));}return Buffer.concat(a);}
let manager=null,selected=null,ciProfile=null;
// Only hosted CI with the native probe flag may load a disposable test trust anchor.
// The normal launch never reads a mutable key or test profile.
if(ci&&process.env.CI==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.JWOO_STAGE3_PACKAGE_TEST==='1'&&process.env.JWOO_STAGE5_E2E==='1'&&process.env.JWOO_STAGE5_UPDATE_TEST==='1'){
 const runner=await realpath(process.env.RUNNER_TEMP),root=await realpath(process.env.JWOO_STAGE3_TEST_ROOT),rel=path.relative(runner,root);
 if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('Invalid CI update root');
 ciProfile=path.join(root,'profile');const key=await readFile(path.join(root,'test-update-public.pem'),'utf8');
 manager=await createUpdater(path.join(ciProfile,'EngineUpdates'),key);selected=await manager.active();if(!selected)throw Error('Missing signed CI candidate');
}
if(!ci&&!preparedDev&&UPDATE_PUBLIC_KEY){
 try{
  await mkdir(profile,{recursive:true,mode:0o700});manager=await createUpdater(path.join(profile,'EngineUpdates'),UPDATE_PUBLIC_KEY);
  try{selected=await manager.active();}catch{selected=await manager.rollback().catch(()=>null);}
  // Fixed authenticated release metadata origin; no caller-provided key or URL.
  const endpoint=UPDATE_ORIGIN+'/engine-updates/'+TARGET;
  try{
   const [manifest,signature]=await Promise.all([fetchBounded(endpoint+'/manifest.json',1024*1024),fetchBounded(endpoint+'/manifest.sig',64)]);
   const {parseManifest}=await import('./engine-updater.mjs');const m=parseManifest(manifest,signature,UPDATE_PUBLIC_KEY);
   if(m.version>(await manager.state()).highest){
    console.log('JWOO_UPDATE_CHECKING');
    const signal=AbortSignal.timeout(900000),r=await fetch(endpoint+'/'+m.version+'/payload.bin',{redirect:'error',signal,credentials:'omit'});
    if(!r.ok||!r.body)throw Error('UPDATE_DOWNLOAD_FAILED');
    const candidate=await manager.prepare({manifest,signature,source:Readable.fromWeb(r.body),signal});
    selected=await manager.activate(candidate,probe);
   }
  }catch{console.log('JWOO_UPDATE_DEFERRED');}
 }catch{manager=null;selected=null;console.log('JWOO_UPDATE_DEFERRED');}
}
let activeChild=null,inputEnded=false,stopRequested=false;
const input=createInterface({input:process.stdin,terminal:false});
input.on('line',l=>{if(l==='STOP'){stopRequested=true;if(activeChild&&!activeChild.stdin.destroyed)activeChild.stdin.write('STOP\n');}});
input.on('close',()=>{inputEnded=true;activeChild?.stdin.end();});
async function launch(payload){
 const child=spawn(node(payload),[path.join(payload,'vocal-engine','desktop-entry.mjs'),...process.argv.slice(2)],{env:cleanEnv(),stdio:['pipe','pipe','pipe'],windowsHide:true});
 let ready=false,forward=true,lines='';
 child.stdout.on('data',b=>{if(forward)process.stdout.write(b);lines+=b.toString();let i;while((i=lines.indexOf('\n'))>=0){const l=lines.slice(0,i).trim();lines=lines.slice(i+1);if(l==='JWOO_DESKTOP_READY')ready=true;}if(lines.length>4096)lines='';});
 child.stderr.pipe(process.stderr,{end:false});
 const startupDeadline=setTimeout(()=>{if(!ready)child.kill();},150000);startupDeadline.unref();
 activeChild=child;child.stdin.on('error',()=>{});if(stopRequested)child.stdin.write('STOP\n');if(inputEnded)child.stdin.end();
 try{const [code]=await once(child,'close');return {code,ready};}catch{return {code:1,ready};}finally{clearTimeout(startupDeadline);forward=false;activeChild=null;}
}
let result=await launch(selected?.payload||base);
if(selected&&!result.ready&&manager&&!stopRequested&&(!inputEnded||ciProfile)){
 try{const failedVersion=selected.version,previous=await manager.rollback();console.log('JWOO_UPDATE_ROLLED_BACK');result=await launch(previous?.payload||base);if(ciProfile){if(!previous||!result.ready||result.code!==0)throw Error('CI fallback failed');await writeFile(path.join(ciProfile,'e2e-update-fallback.json'),JSON.stringify({status:'PASS_STAGE5_SIGNED_BOOT_FALLBACK',failedVersion,restoredVersion:previous.version,highest:(await manager.state()).highest,actualLaunch:true,testKeyOnly:true}),{flag:'wx',mode:0o600});}}catch{result={code:1};}
}
input.close();process.exit(result.code===0?0:1);
