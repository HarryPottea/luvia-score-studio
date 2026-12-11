// Hosted smoke of the real stock Electron app with the real candidate engine.
// Automated startup and graph state do not establish physical output latency.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {_electron as electron} from 'playwright';
const root=resolve(process.argv[2]||'.');
if(process.platform!=='darwin'||process.arch!=='arm64'||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||root!==join(process.env.RUNNER_TEMP,'jwoo-prepared-mac'))throw Error('Hosted Apple Silicon only');
const manifest=JSON.parse(await readFile(join(root,'J-WOO-DEV-MANIFEST.json'),'utf8'));
assert.equal(manifest.revision,process.env.GITHUB_SHA);
assert.equal(manifest.nativeAcceptance,false);
assert.equal(manifest.eligibleForDelivery,false);
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('JWOO_')&&!k.startsWith('OPENUTAU_')&&!['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'].includes(k)));
Object.assign(env,{JWOO_DESKTOP_DEV_PREPARED:'1',JWOO_DESKTOP_DEV_PAYLOAD:join(root,'JwooPayload')});
const app=await electron.launch({executablePath:join(root,'Electron.app','Contents','MacOS','Electron'),args:[join(root,'App')],env,timeout:120000});
try{
 const page=await app.firstWindow({timeout:180000});
 await page.waitForURL('http://127.0.0.1:19474/?studio=desktop',{timeout:30000});
 const appState=await app.evaluate(({app})=>({packaged:app.isPackaged,profile:app.getPath('userData')}));
 assert.equal(appState.packaged,false);
 assert.ok(appState.profile.endsWith('/J-WOO Studio Prepared Preview Dev'));
 const unauthorized=await fetch('http://127.0.0.1:19470/preview/prepare',{method:'POST',headers:{Origin:'http://127.0.0.1:19474'}});
 // The review origin is allowed; the unauthenticated request must stop at the auth gate.
 assert.equal(unauthorized.status,401);
 assert.deepEqual(await unauthorized.json(),{error:'Unauthorized'});
 await page.locator('#file-input').setInputFiles(join(root,'J-WOO-Prepared-Test-Signal.musicxml'));
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const dialog=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await dialog.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:40000});
 await dialog.locator('[data-studio-action=play-live]').click();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:12000});
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>.2,{},{timeout:6000});
 console.log('MAC_PREPARED_STUDIO_REAL_NATIVE_STARTUP_PASS',manifest.revision,'preparedGraph=true physical=false logic=false');
}finally{
 // Handle the confirmation even if the test failed before its last action.
 const proc=app.process();
 if(proc.exitCode===null&&proc.signalCode===null){
  const cleanup=setTimeout(()=>{if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM');},5000);
  try{await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});}).catch(()=>{});await app.close().catch(()=>{});}
  finally{clearTimeout(cleanup);}
 }
}
