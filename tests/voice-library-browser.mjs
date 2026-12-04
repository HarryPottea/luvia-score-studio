// Actual built Voice Library UI with deterministic synthetic API; no voice assets.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
const site='http://127.0.0.1:4173',local='http://127.0.0.1:19470',key='x'.repeat(32);
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
let browser;
const female={id:'chiaki-v1.7',label:'Chiaki v1.7',gender:'여성',credit:'Vocal: Chiaki',termsUrl:'https://chiaki.ch/en/character/chiaki',termsRevision:'fixture-r1',availability:'available',bytes:451343533,installed:false,removable:true,version:'1.7'};
const reserve=6*1024**3,required=female.bytes+reserve;
female.storage={state:'sufficient',archiveBytes:female.bytes,reserveBytes:reserve,requiredBytes:required,availableBytes:10*1024**3,shortfallBytes:0};
const male={id:'aegaeon',label:'AEGAEON (UTAU PLUS)',gender:'남성',credit:'Vocal: AEGAEON',termsUrl:'https://mage-p.weebly.com/aegaeon.html',termsRevision:'pending',availability:'awaiting-source-authorization',bytes:0,installed:false};
const voice={id:'fixture-installed-chiaki',label:'Chiaki v1.7',gender:'여성',credit:'Vocal: Chiaki',termsUrl:female.termsUrl,expressions:['pitch'],noteEditVersion:1,catalogId:'chiaki-v1.7'};
let job=null,jobCount=0,startCalls=0,retryCalls=0,cancelCalls=0,removeCalls=0,mode='normal',polls=0,managed=true,online=true;
const cors={'access-control-allow-origin':site,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
const makeJob=()=>({jobId:'job-'+(++jobCount),modelId:female.id,state:'downloading',received:100000000,total:female.bytes,attempt:1,error:null});
try{
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(site)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route(local+'/**',async route=>{
  const r=route.request(),p=new URL(r.url()).pathname;
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(!online)return route.abort();
  if(p==='/health')return route.fulfill({json:{engine:'jwoo-vocal',version:2,pairing:true,managedInstall:managed},headers:cors});
  if(p==='/pair')return route.fulfill({json:{key},headers:cors});
  if(r.headers().authorization!=='Bearer '+key)return route.fulfill({status:401,json:{error:'Unauthorized'},headers:cors});
  if(p==='/voices')return route.fulfill({json:{voices:female.installed?[voice]:[]},headers:cors});
  if(p==='/catalog')return route.fulfill({json:{models:[female,male]},headers:cors});
  if(p==='/install/status'){polls++;if(job&&mode==='finish'){job={...job,state:'installed',received:female.bytes};female.installed=true;}if(job&&mode==='fail'){job={...job,state:'failed',error:'DIGEST_MISMATCH'};}if(job&&mode==='disk'){job={...job,state:'failed',error:'DISK_FULL',storage:{...female.storage,state:'insufficient',availableBytes:4*1024**3,shortfallBytes:required-4*1024**3}};}return route.fulfill({json:{job},headers:cors});}
  if(p==='/install/remove'){removeCalls++;assert.deepEqual(r.postDataJSON(),{modelId:female.id,confirmed:true});female.installed=false;mode='normal';job={jobId:'job-'+(++jobCount),operation:'remove',modelId:female.id,state:'removed',received:0,total:0,attempt:0,error:null,cleanup:'BANK_REMOVED'};return route.fulfill({status:202,json:{job},headers:cors});}
  if(p==='/install'){startCalls++;assert.deepEqual(r.postDataJSON(),{modelId:female.id,termsRevision:female.termsRevision,accepted:true});job=makeJob();if(mode==='lost')return route.abort();return route.fulfill({status:202,json:{job},headers:cors});}
  if(p==='/install/cancel'){cancelCalls++;assert.deepEqual(r.postDataJSON(),{jobId:job.jobId});job={...job,state:'cancelled',error:'CANCELLED'};return route.fulfill({status:202,json:{job},headers:cors});}
  if(p==='/install/retry'){retryCalls++;assert.deepEqual(r.postDataJSON(),{jobId:job.jobId});job=makeJob();return route.fulfill({status:202,json:{job},headers:cors});}
  return route.fulfill({status:404,headers:cors});
 });
 await page.goto(site,{waitUntil:'domcontentloaded'});await page.locator('.jwoo-vocal-launch').click();const d=page.locator('.jwoo-vocal-dialog'),lib=d.locator('.vocal-voice-library');
 await d.locator('[data-pair]').waitFor();await page.waitForFunction(()=>!document.querySelector('[data-pair]').disabled&&document.querySelector('[data-engine]').textContent.includes('감지됨'));
 await d.locator('[data-pair]').click();await lib.locator('[data-library-install="chiaki-v1.7"]').waitFor();
 assert.match(await lib.locator('[data-voice-id="chiaki-v1.7"] .voice-library-storage').textContent(),/필요 6\.42 GiB.*가용 10\.00 GiB/);
 assert.equal(await lib.locator('[data-library-install="aegaeon"]').count(),0);assert.match(await lib.locator('[data-voice-id="aegaeon"]').textContent(),/준비 중/);
 await lib.locator('[data-library-filter="남성"]').click();assert.equal(await lib.locator('[data-voice-id]').count(),1);
 await lib.locator('[data-library-filter="all"]').click();
 await lib.locator('[data-library-install="chiaki-v1.7"]').click();assert.equal(await lib.locator('[data-library-confirm]').isDisabled(),true);assert.equal(startCalls,0);
 assert.match(await lib.locator('[data-library-consent-panel] .voice-library-storage').textContent(),/임시 작업 여유 6\.00 GiB/);
 await lib.locator('[data-library-consent]').check();await lib.locator('[data-library-confirm]').click();
 await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='다운로드 중');
 assert.equal(await lib.locator('[data-library-progress]').getAttribute('value'),'22');assert.equal(startCalls,1);
 assert.equal(await lib.locator('[data-library-install]').isDisabled(),true);
 await lib.locator('[data-library-cancel]').click();await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='설치 취소됨');assert.equal(cancelCalls,1);
 mode='fail';await lib.locator('[data-library-retry]').click();await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='설치 실패');
 assert.match(await lib.locator('[data-library-error]').textContent(),/무결성/);assert.equal(retryCalls,1);
 mode='normal';await lib.locator('[data-library-retry]').click();await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='다운로드 중');
 await d.locator('[data-close]').click();await sleep(150);const oldPolls=polls;await sleep(1300);assert.equal(polls,oldPolls);
 mode='finish';await page.locator('.jwoo-vocal-launch').click();await lib.locator('[data-library-use="chiaki-v1.7"]').waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-model]').value==='fixture-installed-chiaki');
 assert.equal(await lib.locator('[data-library-job-state]').textContent(),'설치 완료');
 assert.equal(await d.locator('[data-render]').isEnabled(),true);assert.equal(startCalls,1);assert.equal(retryCalls,2);
 await page.reload();await page.locator('.jwoo-vocal-launch').click();await lib.locator('[data-library-use="chiaki-v1.7"]').waitFor();
 assert.equal(startCalls,1);
 await lib.locator('[data-library-remove="chiaki-v1.7"]').waitFor();
 page.once('dialog',dialog=>dialog.dismiss());await lib.locator('[data-library-remove="chiaki-v1.7"]').click();assert.equal(removeCalls,0);
 page.once('dialog',dialog=>dialog.accept());await lib.locator('[data-library-remove="chiaki-v1.7"]').click();await lib.locator('[data-library-install="chiaki-v1.7"]').waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-library-job-state]')?.textContent==='모델 등록 제거 완료'&&document.querySelector('[data-render]').disabled);
 assert.equal(removeCalls,1);assert.match(await lib.locator('[data-library-error]').textContent(),/검증된 모델 파일 제거 완료/);assert.equal(await lib.locator('[data-library-retry]').isVisible(),false);
 console.log('PASS_STAGE3_VOICE_REMOVAL_UI consent=true cancel=true registryRefresh=true noStaleRender=true syntheticAPI=true');
 // Lost request response: query existing job, never auto-resubmit.
 female.installed=false;job=null;mode='lost';await lib.locator('[data-library-refresh]').click();await lib.locator('[data-library-install="chiaki-v1.7"]').click();
 await lib.locator('[data-library-consent]').check();await lib.locator('[data-library-confirm]').click();
 await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='다운로드 중');
 assert.equal(startCalls,2);await sleep(1200);assert.equal(startCalls,2);
 // Transport loss while a managed install exists: reconcile on reconnect,
 // never post the install again or require another approval for the same key.
 online=false;await lib.waitFor({state:'hidden',timeout:15000});
 assert.equal(await d.locator('[data-render]').isDisabled(),true);
 online=true;await lib.waitFor({state:'visible',timeout:15000});
 await page.waitForFunction(()=>document.querySelector('[data-library-job-state]')?.textContent==='다운로드 중');
 assert.equal(startCalls,2);assert.equal(retryCalls,2);
 mode='disk';await page.waitForFunction(()=>document.querySelector('[data-library-job-state]').textContent==='설치 실패');
 assert.match(await lib.locator('[data-library-error]').textContent(),/가용 4\.00 GiB.*부족 2\.42 GiB/);
 await d.locator('[data-disconnect]').click();assert.equal(await lib.locator('[data-voice-id]').count(),0);
 assert.match(await lib.locator('[data-library-status]').textContent(),/연결을 승인/);
 // Legacy engine support does not advertise a managed catalog.
 managed=false;await d.locator('[data-close]').click();await page.locator('.jwoo-vocal-launch').click();
 await lib.waitFor({state:'hidden'});
 assert.equal(await lib.isVisible(),false);assert.deepEqual(errors,[]);
 console.log('PASS_STAGE2_VOICE_LIBRARY_UI consent=true pair=true filters=true maleBlocked=true progress=true cancel=true retry=true failure=true reopen=true reload=true modelRefresh=true lostResponseNoDuplicate=true disconnect=true legacy=true syntheticAPI=true');
}finally{await browser?.close();server.kill();}
