// Actual Electron shell on Windows hosted CI; disposable synthetic bridge,
// not a native singing/model or physical-device acceptance test.
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm,realpath} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {_electron as electron} from 'playwright';
if(process.platform!=='win32'||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Hosted Windows CI only');
const root=await mkdtemp(path.join(await realpath(process.env.RUNNER_TEMP),'jwoo-electron-'));
const payload=path.join(root,'payload'),profile=path.join(root,'local','J-WOO Vocal Engine 5.1'),repo=process.cwd();
const key=randomBytes(32).toString('hex'),proof=path.join(root,'proof.json'),savePath=path.join(root,'guide.wav'),wavPath=path.join(root,'fixture.wav');
let application;
try{
 await mkdir(profile,{recursive:true});await mkdir(path.join(payload,'runtime'),{recursive:true});await mkdir(path.join(payload,'vocal-engine'),{recursive:true});
 await writeFile(path.join(profile,'bridge.key'),key,{flag:'wx'});await copyFile(process.execPath,path.join(payload,'runtime','node.exe'));
 const urls=Object.fromEntries(['vocal-engine/review-site.mjs','src/vocal-workflow.js','src/vocal-core.js','src/vocal-analysis.js'].map(p=>[p,pathToFileURL(path.join(repo,p)).href]));
 await writeFile(path.join(payload,'vocal-engine','desktop-bootstrap.mjs'),[
  "import http from 'node:http';",
  "import {readFile,writeFile} from 'node:fs/promises';",
  "import {createHash} from 'node:crypto';",
  "import {createInterface} from 'node:readline';",
  "import {startReviewSite} from "+JSON.stringify(urls['vocal-engine/review-site.mjs'])+";",
  "import {encodePcm16} from "+JSON.stringify(urls['src/vocal-workflow.js'])+";",
  "import {secondsAt} from "+JSON.stringify(urls['src/vocal-core.js'])+";",
  "import {ANALYSIS_VERSION} from "+JSON.stringify(urls['src/vocal-analysis.js'])+";",
  "const key=await readFile("+JSON.stringify(path.join(profile,'bridge.key'))+",'utf8'),site='http://127.0.0.1:19474',calls=[];let wav;",
  "const voice={id:'fixture',label:'Synthetic only',gender:'여성',credit:'Fixture only',termsUrl:'https://example.invalid/',noteEditVersion:1,expressions:['pitch','vibrato','dyn','phoneme-timing','pexp']};",
  "const review=await startReviewSite("+JSON.stringify(path.join(repo,'dist'))+");",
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
 const executable=path.join(repo,'desktop','node_modules','electron','dist','electron.exe');
 application=await electron.launch({executablePath:executable,args:[path.join(repo,'desktop'),'--user-data-dir='+path.join(root,'userdata')],env:{...process.env,LOCALAPPDATA:path.join(root,'local'),JWOO_DESKTOP_DEV_PAYLOAD:payload},timeout:90000});
 const page=await application.firstWindow({timeout:90000}),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.waitForLoadState('domcontentloaded');
 assert.equal(await page.evaluate(()=>window.jwooDesktop?.active),true);
 assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
 const prefs=await application.evaluate(({BrowserWindow})=>{const p=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return {sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration,webSecurity:p.webSecurity};});
 assert.deepEqual(prefs,{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true});
 const fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
 await page.locator('#file-input').setInputFiles({name:'desktop.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const d=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'),{},{timeout:30000});
 assert.equal(await d.locator('[data-pair]').isVisible(),false);
 assert.equal(await d.locator('[data-token]').inputValue(),'desktop-window');
 assert.equal(await page.evaluate(()=>window.open('https://example.invalid/')===null),true);
 assert.equal(await page.evaluate(async()=>{try{await fetch('http://127.0.0.1:19470/pair',{method:'POST'});return false;}catch{return true;}}),true);
 await d.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:30000});
 // Replace only the native dialog selection in this test harness, not in app code.
 await application.evaluate(({dialog},selected)=>{dialog.showSaveDialogSync=()=>selected;},savePath);
 await d.locator('[data-workspace-nav=export]').click();await d.locator('[data-download]').click();
 let saved=null;for(let i=0;i<80;i++){try{saved=await readFile(savePath);if(saved.equals(await readFile(wavPath)))break;}catch{}await sleep(250);}
 assert.deepEqual(saved,await readFile(wavPath));assert.deepEqual(errors,[]);
 await application.evaluate(({dialog,app})=>{dialog.showMessageBox=async()=>({response:1});setTimeout(()=>app.quit(),100);});
 let stop=null;for(let i=0;i<80;i++){try{stop=JSON.parse(await readFile(proof,'utf8'));break;}catch{}await sleep(250);}
 assert.equal(stop?.stopped,true);assert.ok(stop.calls.includes('/voices')&&stop.calls.includes('/session')&&stop.calls.includes('/render')&&stop.calls.includes('/analyze'));
 assert.equal(stop.calls.includes('/pair'),false);
 console.log('PASS_DESKTOP_ELECTRON_SYNTHETIC actualElectron=true sandbox=true automaticAuth=true remoteDenied=true nativeSaveBytes=true gracefulStop=true nativeSinging=false OSDialogInteraction=false');
}finally{await application?.close().catch(()=>{});await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:500});}
