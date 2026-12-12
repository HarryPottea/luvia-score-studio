// Installed desktop bootstrap; no shell, login registration or model download.
import path from 'node:path';
import {homedir,arch} from 'node:os';
import {mkdir,lstat,readFile,writeFile,realpath,open} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {startReviewSite,REVIEW_ORIGIN} from './review-site.mjs';
const payload=path.dirname(path.dirname(fileURLToPath(import.meta.url))),windows=process.platform==='win32';
const ci=process.argv.length===3&&process.argv[2]==='--ci-package-probe'&&process.env.CI==='true'&&process.env.JWOO_STAGE3_PACKAGE_TEST==='1';
const origin='https://j-woo.production-cew.com';
const e2e=ci&&process.env.JWOO_STAGE5_E2E==='1'&&process.env.RUNNER_ENVIRONMENT==='github-hosted';
async function dir(p){await mkdir(p,{recursive:true,mode:0o700});const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Invalid profile directory');}
async function keyAt(p){let f;try{f=await open(p,'wx',0o600);await f.writeFile(randomBytes(32).toString('hex'));await f.sync();}catch(e){if(e.code!=='EEXIST')throw e;}finally{await f?.close();}const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||s.size!==64)throw Error('Invalid credential');const k=await readFile(p,'utf8');if(!/^[a-f0-9]{64}$/.test(k))throw Error('Invalid credential');return k;}
let bridge,review,diagnosticRoot=null,phase='startup';
try{
 if(!['win32','darwin'].includes(process.platform)||windows&&arch()!=='x64'||!windows&&!['x64','arm64'].includes(arch()))throw Error('Unsupported platform');
 if(process.argv.length>2&&!ci)throw Error('Invalid launch arguments');
 const studioToken=process.env.JWOO_STUDIO_LAUNCH_TOKEN||'';
 const preparedDev=!!studioToken&&!ci&&process.env.JWOO_DESKTOP_DEV_PREPARED==='1';
 let root;
 if(ci){
  const supplied=process.env.JWOO_STAGE3_TEST_ROOT,runner=process.env.RUNNER_TEMP;
  if(!supplied||!runner||!path.isAbsolute(supplied))throw Error('CI root required');
  const r=await realpath(runner),p=await realpath(supplied),rel=path.relative(r,p);
  if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('CI root outside runner');
  root=path.join(p,'profile');diagnosticRoot=p;
 }else{
  if(windows&&!process.env.LOCALAPPDATA)throw Error('Profile unavailable');
  const name=preparedDev?'J-WOO Vocal Engine Prepared Preview Dev':'J-WOO Vocal Engine 5.1';
  root=windows?path.join(process.env.LOCALAPPDATA,name):path.join(homedir(),'Library','Application Support',name);
 }
 phase='profile';await dir(root);const key=await keyAt(path.join(root,'bridge.key')),port=ci?19473:19470;
 if(studioToken&&(ci||! /^[a-f0-9]{64}$/.test(studioToken)||studioToken===key))throw Error('Invalid Studio launch token');
 for(const k of Object.keys(process.env))if(k.startsWith('JWOO_')||k.startsWith('OPENUTAU_'))delete process.env[k];
 Object.assign(process.env,{JWOO_PORT:String(port),JWOO_VOCAL_KEY:key,JWOO_ORIGIN:origin,JWOO_MODELS:path.join(root,'models.managed.json'),JWOO_RENDERER:path.join(payload,'engine',windows?'JwooRender.exe':'JwooRender'),JWOO_ENGINE_DATA:path.join(root,'ManagedData'),JWOO_PAIRING:ci?'0':'1',JWOO_MANAGED_INSTALL:'1',JWOO_SESSION_FILE:path.join(root,'browser-session.json')});
 const analyzer=path.join(payload,'engine',windows?'jwoo_world_analysis.exe':'jwoo_world_analysis');
 const analyzerStat=await lstat(analyzer).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(analyzerStat){if(!analyzerStat.isFile()||analyzerStat.isSymbolicLink())throw Error('Invalid analyzer');process.env.JWOO_ANALYZER=analyzer;}
 // Seed a disposable consent-session in hosted CI only, before opening HTTP.
 // This is NOT native OS consent; no test endpoint exists in the bridge.
 let integration=null;
 phase='seed-session';if(e2e){const {prepareIntegration}=await import('./stage5-installed-e2e.mjs');integration=await prepareIntegration(root);}
 phase='review-site';const reviewDir=path.join(payload,'vocal-engine','review-site');
 const reviewStat=await lstat(reviewDir).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(reviewStat){if(!reviewStat.isDirectory()||reviewStat.isSymbolicLink())throw Error('Invalid review directory');review=await startReviewSite(reviewDir);process.env.JWOO_REVIEW_ORIGIN=REVIEW_ORIGIN;}
 if(studioToken){if(!review)throw Error('Studio review site required');process.env.JWOO_STUDIO_LAUNCH_TOKEN=studioToken;}
 if(preparedDev){
  const packer=path.join(payload,'engine',windows?'pack-world-features.exe':'pack-world-features');
  const asset=path.join(reviewDir,'assets','jwoo-prepared-preview','renderer.wasm');
  for(const f of [packer,asset]){const s=await lstat(f);if(!s.isFile()||s.isSymbolicLink())throw Error('Invalid prepared preview artifact');}
  process.env.JWOO_LIVE_PREVIEW_PACKER=packer;
 }
 phase='bridge-import';bridge=await import('./server.mjs');
 const call=async(route,token=key,from=origin)=>fetch('http://127.0.0.1:'+port+route,{headers:{Origin:from,...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(125000)});
 phase='health';const h=await call('/health');if(!h.ok)throw Error('Managed bridge startup failed');const health=await h.json();if(!health.managedInstall||health.releaseVersion!=='5.4')throw Error('Managed bridge release mismatch');
 if(!health.audioAnalysis||!health.audioTuning||!health.audioTiming||!health.reviewSite)throw Error('Incomplete J-WOO 5.4 release payload');
 phase='native-discovery';const r=await call('/voices');if(!r.ok||!Array.isArray((await r.json()).voices))throw Error('Native renderer unavailable');
 if(studioToken){const local=await call('/voices',studioToken,REVIEW_ORIGIN);if(!local.ok||!Array.isArray((await local.json()).voices))throw Error('Studio launch authorization failed');if((await call('/voices',studioToken,origin)).status!==401)throw Error('Studio origin scope failed');}
 console.log('JWOO_DESKTOP_READY');
 if(ci){
  phase='initial-gates';assert.equal((await call('/catalog',null)).status,401);assert.equal((await call('/catalog',key,'https://untrusted.invalid')).status,403);
  const a=await call('/catalog');assert.equal(a.status,200);const catalog=(await a.json()).models;
  assert.ok(catalog.some(v=>v.id==='chiaki-v1.7'&&v.availability==='available'));assert.ok(catalog.some(v=>v.id==='aegaeon'&&v.availability==='awaiting-source-authorization'));
  if(review){phase='local-review';const page=await fetch(REVIEW_ORIGIN+'/');assert.equal(page.status,200);const html=await page.text();assert.ok(html.includes('J-WOO 5.4'));const asset=html.match(/src="(\.\/assets\/[^"\s]+\.js)"/);assert.ok(asset);assert.equal((await fetch(new URL(asset[1],REVIEW_ORIGIN+'/'),{method:'HEAD'})).status,200);assert.equal((await fetch(REVIEW_ORIGIN+'/',{method:'POST'})).status,403);assert.equal((await fetch(REVIEW_ORIGIN+'/%2e%2e%2fpackage.json')).status,404);assert.equal((await call('/catalog',null,REVIEW_ORIGIN)).status,401);const local=await call('/catalog',key,REVIEW_ORIGIN);assert.equal(local.status,200);assert.equal(local.headers.get('access-control-allow-origin'),REVIEW_ORIGIN);assert.equal((await call('/catalog',key,'http://127.0.0.1:19475')).status,403);console.log('PASS_STAGE7_PACKAGED_REVIEW_SITE exactOrigin=true auth=true asset=true traversalDenied=true');}
  phase='integration';if(integration)await integration.run({origin,port,bridge});
  phase='shutdown';
  assert.equal(await bridge.stopBridge(),true);await review?.close();
  await writeFile(path.join(path.dirname(root),'probe-result.json'),JSON.stringify({status:'PASS_STAGE3_INSTALLED_MANAGED_BRIDGE',platform:process.platform,arch:arch(),auth:true,origin:true,catalog:true,native:true,profile:true,releaseAuthorized:false}),{mode:0o600});
  console.log('PASS_STAGE3_INSTALLED_MANAGED_BRIDGE');process.exit(0);
 }
 let quitting=false,orphan=false;
 const traceClose=phase=>{if(preparedDev&&process.env.CI==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')console.log('JWOO_CLOSE_PHASE_'+phase);};
 async function stop(){
  if(quitting)return;
  if(bridge.bridgeBusy()){traceClose('BUSY');if(!orphan)console.log('JWOO_DESKTOP_BUSY');return;}
  quitting=true;
  try{traceClose('BRIDGE');if(await bridge.stopBridge()){traceClose('REVIEW');await review?.close();console.log('JWOO_DESKTOP_STOPPED');process.exit(0);}else{quitting=false;console.log('JWOO_DESKTOP_BUSY');}}catch{console.log('JWOO_DESKTOP_ERROR');process.exit(1);}
 }
 const rl=createInterface({input:process.stdin,terminal:false});
 rl.on('line',line=>{if(line==='STOP')void stop();});
 rl.on('close',()=>{orphan=true;void stop();const t=setInterval(()=>void stop(),1000);t.unref();});
}catch(e){if(ci&&diagnosticRoot){const line=String(e.stack||'').match(/(?:stage5-installed-e2e|desktop-entry|server|session-store|install-manager)\.mjs:(\d+):(\d+)/);const code=typeof e.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.code)?e.code:null;const report={phase,step:e.jwooStep||null,code,name:e.name==='AssertionError'?'AssertionError':'Error',line:line?Number(line[1]):null,actual:typeof e.actual==='number'||typeof e.actual==='boolean'?e.actual:null,expected:typeof e.expected==='number'||typeof e.expected==='boolean'?e.expected:null,installError:e.jwooInstallError||null};await writeFile(path.join(diagnosticRoot,'probe-failure.json'),JSON.stringify(report),{mode:0o600}).catch(()=>{});}try{await bridge?.stopBridge();await review?.close();}catch{}console.error('J-WOO desktop startup failed: '+(e.code==='EADDRINUSE'?'PORT_IN_USE':'STARTUP_FAILED'));console.log('JWOO_DESKTOP_ERROR');process.exit(1);}
