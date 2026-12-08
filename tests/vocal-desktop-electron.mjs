// Actual Electron shell on Windows/macOS hosted CI; disposable synthetic bridge,
// not a native singing/model or physical-device acceptance test.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm,realpath,cp} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {homedir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {_electron as electron} from 'playwright';
import {assembleWindowsStudio} from '../desktop/package-windows.mjs';
import {assembleMacStudio} from '../desktop/package-mac.mjs';
const packaged=process.argv.length===3&&process.argv[2]==='--packaged-synthetic';
if(process.argv.length!==2&&!packaged)throw Error('Unexpected test argument');
const win=process.platform==='win32',mac=process.platform==='darwin';
if((!win&&!mac)||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Hosted Windows/macOS CI only');
const root=await mkdtemp(path.join(await realpath(process.env.RUNNER_TEMP),'jwoo-electron-'));
const payload=path.join(root,'payload'),profile=win?path.join(root,'local','J-WOO Vocal Engine 5.1'):path.join(homedir(),'Library','Application Support','J-WOO Vocal Engine 5.1'),repo=process.cwd();
const key=randomBytes(32).toString('hex'),proof=path.join(root,'proof.json'),savePath=path.join(root,'guide.wav'),wavPath=path.join(root,'fixture.wav');
let application,ownedProcess=null,phase='fixture',passed=false,ownedProfile=false;
const mark=p=>{phase=p;console.log('DESKTOP_ELECTRON_PHASE '+p);};
function terminateTestProcess(){
 const p=ownedProcess;
 if(p&&Number.isSafeInteger(p.pid)&&p.pid>0&&p.exitCode===null&&p.signalCode===null){
  // Kill only the process tree created by this isolated hosted CI test.
  try{if(win)execFileSync('taskkill.exe',['/PID',String(p.pid),'/T','/F'],{stdio:'ignore',timeout:5000,windowsHide:true});else p.kill('SIGKILL');}catch{}
 }
}
const limit=setTimeout(()=>{console.error('DESKTOP_ELECTRON_DEADLINE phase='+phase);terminateTestProcess();process.exit(1);},240000);limit.unref();
try{
 await mkdir(path.dirname(profile),{recursive:true});await mkdir(profile);ownedProfile=true;await mkdir(path.join(payload,'runtime'),{recursive:true});await mkdir(path.join(payload,'vocal-engine'),{recursive:true});
 await writeFile(path.join(profile,'bridge.key'),key,{flag:'wx'});await copyFile(process.execPath,path.join(payload,'runtime',win?'node.exe':'node'));
 const urls=Object.fromEntries(['vocal-engine/review-site.mjs','src/vocal-workflow.js','src/vocal-core.js','src/vocal-analysis.js'].map(p=>[p,pathToFileURL(path.join(repo,p)).href]));
 await writeFile(path.join(payload,'vocal-engine','desktop-bootstrap.mjs'),[
  "import http from 'node:http';",
  "import {fileURLToPath} from 'node:url';",
  "import {readFile,writeFile} from 'node:fs/promises';",
  "import {createHash} from 'node:crypto';",
  "import {createInterface} from 'node:readline';",
  "import {startReviewSite} from "+JSON.stringify(urls['vocal-engine/review-site.mjs'])+";",
  "import {encodePcm16} from "+JSON.stringify(urls['src/vocal-workflow.js'])+";",
  "import {secondsAt} from "+JSON.stringify(urls['src/vocal-core.js'])+";",
  "import {ANALYSIS_VERSION} from "+JSON.stringify(urls['src/vocal-analysis.js'])+";",
  "const key=process.env.JWOO_STUDIO_LAUNCH_TOKEN,site='http://127.0.0.1:19474',calls=[];let wav;",
  "if(!/^[a-f0-9]{64}$/.test(key)||key===await readFile("+JSON.stringify(path.join(profile,'bridge.key'))+",'utf8'))throw Error('Expected ephemeral launch credential');",
  "const voice={id:'fixture',label:'Synthetic only',gender:'여성',credit:'Fixture only',termsUrl:'https://example.invalid/',noteEditVersion:1,expressions:['pitch','vibrato','dyn','phoneme-timing','pexp']};",
  "const review=await startReviewSite(fileURLToPath(new URL('./review-site/',import.meta.url)));",
  "const server=http.createServer(async(req,res)=>{try{const p=req.url;const json=(code,v)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(v));};",
  "if(req.headers.host!=='127.0.0.1:19470'||req.headers.origin!==site)return json(403,{});",
  "res.setHeader('Access-Control-Allow-Origin',site);res.setHeader('Access-Control-Allow-Headers','authorization,content-type');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.setHeader('Access-Control-Allow-Private-Network','true');",
  "if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}",
  "if(p==='/health')return json(200,{engine:'jwoo-vocal',version:2,pairing:false,releaseVersion:'5.4',audioAnalysis:true,audioTuning:true,audioTiming:true,revocableSession:true,instanceId:'synthetic-ci'});",
  "if(req.headers.authorization!=='Bearer '+key)return json(401,{});calls.push(p);",
  "if(p==='/voices')return json(200,{voices:[voice]});if(p==='/session')return json(200,{authorized:true});",
  "if(p==='/catalog')return json(200,{models:[]});if(p==='/install/status')return json(200,{job:null});",
  "const chunks=[];for await(const b of req)chunks.push(b);const data=Buffer.concat(chunks);",
  "if(p==='/render'){const plan=JSON.parse(data).plan,rate=16000,frames=Math.round(secondsAt(plan,plan.duration)*rate);wav=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>.15*Math.sin(2*Math.PI*329.62756*i/rate)}));await writeFile("+JSON.stringify(wavPath)+",wav);res.writeHead(200,{'Content-Type':'audio/wav'});res.end(wav);return;}",
  "if(p==='/analyze'&&wav?.equals(data)){const rate=16000,samples=(wav.length-44)/2;return json(200,{version:ANALYSIS_VERSION,sourceSha256:createHash('sha256').update(data).digest('hex'),rate,samples,hopMs:10,frames:Array.from({length:Math.ceil(samples/160)},()=>[329.62756,-.15,.15,.10])});}",
  "return json(404,{});}catch(e){res.writeHead(500);res.end();}});",
  "await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(19470,'127.0.0.1',resolve);});",
  "console.log('JWOO_DESKTOP_READY');",
  "const rl=createInterface({input:process.stdin});rl.on('line',async line=>{if(line!=='STOP')return;await writeFile("+JSON.stringify(proof)+",JSON.stringify({calls,stopped:true}));await review.close();server.closeAllConnections();server.close(()=>process.exit(0));rl.close();});"
 ].join('\n'));
 await cp(path.join(repo,'dist'),path.join(payload,'vocal-engine','review-site'),{recursive:true});
 const electronDist=path.join(repo,'desktop','node_modules','electron','dist');
 let executable=win?path.join(electronDist,'electron.exe'):path.join(electronDist,'Electron.app','Contents','MacOS','Electron');
 if(packaged){
  mark('assemble-synthetic-package');
  // Deliberately synthetic placeholder native payload, never uploaded/distributed.
  for(const dir of ['engine','src','licenses'])await mkdir(path.join(payload,dir));
  for(const name of [win?'engine/JwooRender.exe':'engine/JwooRender',win?'engine/jwoo_world_analysis.exe':'engine/jwoo_world_analysis','src/vocal-core.js','src/vocal-workflow.js','src/vocal-analysis.js','src/vocal-tuning.js','src/vocal-timing.js','vocal-engine/desktop-entry.mjs','vocal-engine/server.mjs','licenses/Node-LICENSE.txt','licenses/OpenUtau-LICENSE.txt'])await writeFile(path.join(payload,name),'SYNTHETIC TEST FIXTURE ONLY\n');
  await writeFile(path.join(payload,'package.json'),'{"type":"module","private":true}');
  const assembled=await (win?assembleWindowsStudio:assembleMacStudio)({stage:payload,electronDist,out:path.join(root,win?'studio':'J-WOO Studio.app')});
  executable=assembled.executable;
  const manifest=JSON.parse(await readFile(path.join(root,win?'studio':'J-WOO Studio.app/Contents/Resources','J-WOO-PACKAGE-MANIFEST.json'),'utf8'));
  assert.equal(manifest.nativeAcceptance,false);assert.equal(manifest.signature,win?'unsigned':'adhoc');
  const files=win?manifest.files:manifest.payloadFiles;assert.equal(files.length,assembled.files);
  assert.ok(files.some(f=>f.path===(win?'resources/JwooPayload/':'')+'vocal-engine/review-site/index.html'));
  await assert.rejects(()=>(win?assembleWindowsStudio:assembleMacStudio)({stage:payload,electronDist,out:path.join(root,win?'studio':'J-WOO Studio.app')}));
 }
 mark('launch');
 application=await electron.launch({executablePath:executable,args:[...(packaged?[]:[path.join(repo,'desktop')]),'--user-data-dir='+path.join(root,'userdata')],env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='JWOO_DESKTOP_DEV_PAYLOAD')),LOCALAPPDATA:path.join(root,'local'),...(packaged?{}:{JWOO_DESKTOP_DEV_PAYLOAD:payload})},timeout:90000});
 ownedProcess=application.process();
 mark('first-window');
 const page=await application.firstWindow({timeout:45000}),errors=[];
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(String(e)));
 mark('document-ready');
 await page.waitForURL('http://127.0.0.1:19474/?studio=desktop',{waitUntil:'domcontentloaded',timeout:20000});
 await page.locator('#file-input').waitFor({state:'attached',timeout:15000});
 mark('preload-marker');
 assert.equal(await page.evaluate(()=>window.jwooDesktop?.active),true);
 assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
 mark('sandbox-preferences');
 assert.equal(await application.evaluate(({app})=>app.isPackaged),packaged);
 const prefs=await application.evaluate(({BrowserWindow})=>{const p=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return {sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration,webSecurity:p.webSecurity};});
 assert.deepEqual(prefs,{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true});
 mark('load-score');
 const fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
 await page.locator('#file-input').setInputFiles({name:'desktop.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'),{},{timeout:20000});
 mark('open-vocal-studio');
 await page.locator('.jwoo-vocal-launch').click();
 const d=page.locator('.jwoo-vocal-dialog');
 mark('automatic-auth');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'),{},{timeout:30000});
 assert.equal(await d.locator('[data-pair]').isVisible(),false);
 assert.equal(await d.locator('[data-token]').inputValue(),'desktop-window');
 mark('remote-denied');
 assert.equal(await page.evaluate(()=>window.open('https://example.invalid/')===null),true);
 assert.equal(await page.evaluate(async()=>{try{await fetch('http://127.0.0.1:19470/pair',{method:'POST'});return false;}catch{return true;}}),true);
 mark('render-and-analyze');
 await d.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:30000});
 // Replace only the native dialog selection in this test harness, not in app code.
 mark('native-save');
 await application.evaluate(({dialog},selected)=>{dialog.showSaveDialogSync=()=>selected;},savePath);
 await d.locator('[data-workspace-nav=export]').click();await d.locator('[data-download]').click();
 let saved=null;for(let i=0;i<80;i++){try{saved=await readFile(savePath);if(saved.equals(await readFile(wavPath)))break;}catch{}await sleep(250);}
 assert.deepEqual(saved,await readFile(wavPath));assert.deepEqual(errors,[]);
 mark('project-checkpoint');
 await d.locator('[data-workspace-nav=project]').click();
 await d.locator('[data-project-title]').fill('Desktop restart checkpoint');
 await d.locator('[data-checkpoint]').click();
 await page.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent==='로컬 이력 저장 완료');
 assert.equal(await d.locator('[data-history-load]').count(),1);
 mark('graceful-stop');
 await application.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});setTimeout(()=>app.quit(),100);});
 let stop=null;for(let i=0;i<80;i++){try{stop=JSON.parse(await readFile(proof,'utf8'));break;}catch{}await sleep(250);}
 assert.equal(stop?.stopped,true);assert.ok(stop.calls.includes('/voices')&&stop.calls.includes('/session')&&stop.calls.includes('/render')&&stop.calls.includes('/analyze'));
 assert.equal(stop.calls.includes('/pair'),false);
 for(let i=0;i<120&&ownedProcess.exitCode===null&&ownedProcess.signalCode===null;i++)await sleep(250);
 assert.equal(ownedProcess.exitCode,0);
 await application.close();
 mark('restart-with-same-profile');
 application=await electron.launch({executablePath:executable,args:[...(packaged?[]:[path.join(repo,'desktop')]),'--user-data-dir='+path.join(root,'userdata')],env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='JWOO_DESKTOP_DEV_PAYLOAD')),LOCALAPPDATA:path.join(root,'local'),...(packaged?{}:{JWOO_DESKTOP_DEV_PAYLOAD:payload})},timeout:90000});
 ownedProcess=application.process();
 const restarted=await application.firstWindow({timeout:45000});
 await restarted.waitForURL('http://127.0.0.1:19474/?studio=desktop',{waitUntil:'domcontentloaded',timeout:20000});
 await restarted.locator('#file-input').setInputFiles({name:'desktop.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
 await restarted.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'),{},{timeout:20000});
 await restarted.locator('.jwoo-vocal-launch').click();
 const rd=restarted.locator('.jwoo-vocal-dialog');
 await restarted.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'),{},{timeout:30000});
 await rd.locator('[data-workspace-nav=project]').click();
 const checkpoint=rd.locator('[data-history-load]');
 await checkpoint.waitFor({state:'visible',timeout:15000});
 assert.equal(await checkpoint.count(),1);
 assert.ok((await rd.locator('[data-project-history]').textContent()).includes('Desktop restart checkpoint'));
 await checkpoint.click();
 await rd.locator('[data-project-restore]').waitFor({state:'visible'});
 await rd.locator('[data-project-restore]').click();
 await restarted.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent.startsWith('프로젝트 복원 완료'),{},{timeout:15000});
 assert.equal(await rd.locator('[data-project-title]').inputValue(),'Desktop restart checkpoint');
 assert.equal(await rd.locator('[data-token]').inputValue(),'desktop-window');
 mark('restart-graceful-stop');
 await application.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});setTimeout(()=>app.quit(),100);});
 for(let i=0;i<120&&ownedProcess.exitCode===null&&ownedProcess.signalCode===null;i++)await sleep(250);
 assert.equal(ownedProcess.exitCode,0);
 console.log('PASS_DESKTOP_PROJECT_RESTART explicitCheckpoint=true sameProfile=true restoredSettings=true syntheticBridge=true audioRecovery=false');
 passed=true;mark('accepted');
 console.log('PASS_DESKTOP_ELECTRON_SYNTHETIC packaged='+packaged+' actualElectron=true sandbox=true automaticAuth=true remoteDenied=true nativeSaveBytes=true gracefulStop=true nativeSinging=false OSDialogInteraction=false');
 }catch(error){
 console.error('DESKTOP_ELECTRON_FAILED phase='+phase, error);
 throw error;
}finally{
 // Failed test cleanup must not depend on a modal confirmation or renderer state.
 if(!passed)terminateTestProcess();
 if(application){
  await Promise.race([application.close().catch(()=>{}),sleep(5000)]);terminateTestProcess();
 }
 clearTimeout(limit);
 if(mac&&ownedProfile)await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:500});
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:500});
}
