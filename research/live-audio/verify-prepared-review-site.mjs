// Private built-site smoke: real review HTML and Wasm assets; mocked native
// window flag and vocal render, real Linux analyzer and prepared service.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {startReviewSite,REVIEW_ORIGIN} from '../../vocal-engine/review-site.mjs';
import {createAnalysisService} from '../../vocal-engine/analysis-service.mjs';
import {createWorldPreparedService} from '../../vocal-engine/world-prepared-service.mjs';
import {preparedTestVoice,preparedTestWav} from '../../vocal-engine/prepared-test-voice.mjs';
import {encodePcm16} from '../../src/vocal-workflow.js';
import {secondsAt} from '../../src/vocal-core.js';

const [siteDir,analyzer,packer]=process.argv.slice(2);
if(!siteDir||!analyzer||!packer)throw Error('Usage: <built candidate site> <native analyzer> <native feature packer>');
const site=await startReviewSite(resolve(siteDir)),prepared=createWorldPreparedService(resolve(packer));
const analysis=createAnalysisService(resolve(analyzer));
const api='http://127.0.0.1:19470',requests=[],errors=[];
const cors={'access-control-allow-origin':REVIEW_ORIGIN,'access-control-allow-headers':'authorization,content-type,x-jwoo-source-sha',
 'access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'x-jwoo-source-sha'};
const voice=preparedTestVoice;
const sourceRate=Number(process.env.JWOO_FIXTURE_SOURCE_RATE||48000);
assert.ok([44100,48000].includes(sourceRate));
let browser,wav;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 await page.addInitScript(()=>{window.jwooDesktop={active:true};});
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route(api+'/**',async route=>{
  const req=route.request(),url=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  requests.push(url);
  if(url==='/health')return route.fulfill({headers:cors,json:{engine:'jwoo-vocal',releaseVersion:'5.4',audioAnalysis:true,audioTuning:true,audioTiming:true,livePreparedPreview:true}});
  assert.equal(req.headers().authorization,'Bearer desktop-window');
  if(url==='/voices')return route.fulfill({headers:cors,json:{voices:[voice]}});
  if(url==='/render'){
   const plan=req.postDataJSON().plan,rate=sourceRate,n=Math.round(rate*secondsAt(plan,plan.duration));
   assert.ok(n>=24000&&n<=rate*12,n);
   assert.equal(req.postDataJSON().modelId,voice.id);
   wav=rate===48000?Buffer.from(preparedTestWav(plan)):Buffer.from(encodePcm16({rate,channels:1,frames:n,sample:i=>.16*Math.sin(2*Math.PI*329.6*i/rate)}));
   return route.fulfill({headers:cors,contentType:'audio/wav',body:wav});
  }
  if(url==='/analyze'){
   const bytes=req.postDataBuffer();assert.deepEqual(bytes,wav);
   return route.fulfill({headers:cors,contentType:'application/json',body:(await analysis.analyze(bytes)).body});
  }
  if(url==='/preview/prepare'){
   const bytes=req.postDataBuffer(),sha=createHash('sha256').update(bytes).digest('hex');
   assert.deepEqual(bytes,wav);assert.equal(req.headers()['x-jwoo-source-sha'],sha);
   const f=await prepared.prepare(bytes,sha);
   return route.fulfill({headers:{...cors,'X-JWOO-Source-SHA':sha},contentType:'application/octet-stream',body:f.packed});
  }
  return route.fulfill({status:404,headers:cors});
 });
 const xml=await readFile(new URL('./J-WOO-Prepared-Test-Signal.musicxml',import.meta.url));
 await page.goto(REVIEW_ORIGIN+'/?studio=desktop',{waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles({name:'fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:xml});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const d=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await d.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:20000});
 const preview=d.locator('[data-studio-action=play-live]');
 await preview.click({timeout:3000});
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:10000});
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>.15,{},{timeout:5000});
 assert.equal(requests.filter(r=>r==='/preview/prepare').length,1);
 assert.ok(!requests.some(r=>['/preview/open','/preview/step','/preview/close'].includes(r)));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({builtLocalReview:true,sourceRate,runningPreparedRenderer:true,prepareCount:1,nativeBrowserWindow:false,physicalLatencyMeasured:false}));
}finally{await browser?.close();prepared.close();await site.close();}
