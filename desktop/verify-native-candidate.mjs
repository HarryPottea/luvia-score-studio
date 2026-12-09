// Hosted CI only. Assemble a fresh real-engine package; exercise its actual
// bootstrap, analyzer capabilities and local authenticated bridge. No models
// are downloaded or included; a later licensed singing gate remains required.
import assert from 'node:assert/strict';
import path from 'node:path';
import {homedir} from 'node:os';
import {mkdtemp,realpath,mkdir,lstat,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {_electron as electron} from 'playwright';
import {assembleWindowsStudio} from './package-windows.mjs';
import {assembleMacStudio} from './package-mac.mjs';
import {verifyNativePronunciation,verifyRestartedArchive} from './verify-native-pronunciation.mjs';
const win=process.platform==='win32',mac=process.platform==='darwin';
if((!win&&!mac)||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.env.JWOO_DESKTOP_NATIVE_CANDIDATE!=='1'||process.argv.length!==4)throw Error('Hosted native candidate gate only');
const stage=await realpath(process.argv[2]),out=path.resolve(process.argv[3]);
const root=await mkdtemp(path.join(await realpath(process.env.RUNNER_TEMP),'jwoo-studio-native-'));
const profile=win?path.join(root,'local','J-WOO Vocal Engine 5.1'):path.join(homedir(),'Library','Application Support','J-WOO Vocal Engine 5.1');
let application,ownedProcess,ownProfile=false,passed=false,phase='preflight';
const mark=x=>{phase=x;console.log('DESKTOP_NATIVE_PHASE '+x);};
function terminate(){
 if(ownedProcess?.exitCode===null&&ownedProcess.signalCode===null){
  try{if(win)execFileSync('taskkill.exe',['/PID',String(ownedProcess.pid),'/T','/F'],{stdio:'ignore',timeout:5000,windowsHide:true});else ownedProcess.kill('SIGKILL');}catch{}
 }
}
const pronunciation=process.env.JWOO_DESKTOP_NATIVE_PRONUNCIATION==='1';
const deadline=setTimeout(()=>{console.error('DESKTOP_NATIVE_DEADLINE '+phase);terminate();process.exit(1);},pronunciation?35*60*1000:300000);deadline.unref();
try{
 await mkdir(path.dirname(profile),{recursive:true});
 // Never use or delete an existing profile.
 await mkdir(profile);ownProfile=true;
 const dist=path.resolve('desktop/node_modules/electron/dist');
 mark('assemble');
 const pkg=await (win?assembleWindowsStudio:assembleMacStudio)({stage,electronDist:dist,out});
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('JWOO_')&&!k.startsWith('OPENUTAU_')&&!['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'].includes(k)));
 if(win)env.LOCALAPPDATA=path.join(root,'local');
 mark('launch');
 application=await electron.launch({executablePath:pkg.executable,args:['--user-data-dir='+path.join(root,'userdata')],env,timeout:120000});
 ownedProcess=application.process();
 const page=await application.firstWindow({timeout:180000});
 await page.waitForURL('http://127.0.0.1:19474/?studio=desktop',{waitUntil:'domcontentloaded',timeout:30000});
 await page.locator('#file-input').waitFor({state:'attached',timeout:20000});
 assert.equal(await application.evaluate(({app})=>app.isPackaged),true);
 assert.equal(await page.evaluate(()=>window.jwooDesktop?.active),true);
 mark('real-engine');
 const health=await page.evaluate(async()=>{const r=await fetch('http://127.0.0.1:19470/health');if(!r.ok)throw Error('health '+r.status);return r.json();});
 for(const k of ['managedInstall','audioAnalysis','audioTuning','audioTiming','reviewSite'])assert.equal(health[k],true,k);
 assert.equal(health.releaseVersion,'5.4');
 const voices=await page.evaluate(async()=>{const r=await fetch('http://127.0.0.1:19470/voices',{headers:{Authorization:'Bearer desktop-window'}});if(!r.ok)throw Error('voices '+r.status);return r.json();});
 assert.deepEqual(voices.voices,[]);
 const keyStat=await lstat(path.join(profile,'bridge.key'));assert.ok(keyStat.isFile()&&!keyStat.isSymbolicLink()&&keyStat.size===64);
 const archiveProof=pronunciation?await verifyNativePronunciation(page,mark,{application,root}):null;
 mark('shutdown');
 await application.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});setTimeout(()=>app.quit(),100);});
 for(let i=0;i<120&&ownedProcess.exitCode===null&&ownedProcess.signalCode===null;i++)await sleep(250);
 assert.equal(ownedProcess.exitCode,0);
 if(pronunciation){await application.close();mark('restart-native-package');application=await electron.launch({executablePath:pkg.executable,args:['--user-data-dir='+path.join(root,'userdata')],env,timeout:120000});ownedProcess=application.process();const restarted=await application.firstWindow({timeout:180000});await restarted.waitForURL('http://127.0.0.1:19474/?studio=desktop',{waitUntil:'domcontentloaded',timeout:30000});await verifyRestartedArchive(restarted,mark,application,root,archiveProof);mark('restart-native-shutdown');await application.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});setTimeout(()=>app.quit(),100);});for(let i=0;i<120&&ownedProcess.exitCode===null&&ownedProcess.signalCode===null;i++)await sleep(250);assert.equal(ownedProcess.exitCode,0);}
 passed=true;console.log('PASS_DESKTOP_NATIVE_BOOTSTRAP packaged=true realEngine=true cleanProfile=true nativeSinging='+pronunciation+' releaseAuthorized=false');
} catch(e){console.error('DESKTOP_NATIVE_FAILED phase='+phase,e);throw e;}
finally{
 if(!passed)terminate();
 if(application)await Promise.race([application.close().catch(()=>{}),sleep(5000)]);
 terminate();clearTimeout(deadline);
 if(ownProfile)await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:500});
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:500});
}
