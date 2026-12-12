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
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
import {monitorPreviewWindow} from '../../src/vocal-monitor-source.js';
import {secondsAt} from '../../src/vocal-core.js';

const [siteDir,analyzer,packer]=process.argv.slice(2);
if(!siteDir||!analyzer||!packer)throw Error('Usage: <built candidate site> <native analyzer> <native feature packer>');
const site=await startReviewSite(resolve(siteDir)),prepared=createWorldPreparedService(resolve(packer));
const analysis=createAnalysisService(resolve(analyzer));
const api='http://127.0.0.1:19470',requests=[],errors=[];
const cors={'access-control-allow-origin':REVIEW_ORIGIN,'access-control-allow-headers':'authorization,content-type,x-jwoo-source-sha',
 'access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'x-jwoo-source-sha'};
const voice=preparedTestVoice;
const sourceRate=Number(process.env.JWOO_FIXTURE_SOURCE_RATE||48000),longFixture=process.env.JWOO_FIXTURE_LONG==='1',guarded=process.env.JWOO_FIXTURE_RANGE==='1',sectioned=process.env.JWOO_FIXTURE_SECTION==='1';
assert.ok([44100,48000].includes(sourceRate));
let browser,wav,windowCursor=27,prepareBytes=[];
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 await page.addInitScript(()=>{
  window.jwooDesktop={active:true};
  window.pcmTaps=[];
  window.editorPitchStrokes=[];
  const proto=CanvasRenderingContext2D.prototype,stroke=proto.stroke,clear=proto.fillRect,line=proto.lineTo;
  proto.fillRect=function(x,y,w,h){if(this.canvas.matches('[data-analysis-canvas]')&&x===0&&y===0)window.editorPitchStrokes=[];return clear.call(this,x,y,w,h);};
  proto.lineTo=function(x,y){if(this.canvas.matches('[data-analysis-canvas]'))this.fixtureCurvePoint=[x,y];return line.call(this,x,y);};
  proto.stroke=function(...args){
   if(this.canvas.matches('[data-analysis-canvas]')&&['#8e3929','#26774c','#b17635','#3153a0'].includes(this.strokeStyle))
    window.editorPitchStrokes.push({color:this.strokeStyle,last:this.fixtureCurvePoint});
   return stroke.apply(this,args);
  };
  const Native=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Native{
   constructor(context,name,options){
    super(context,name,options);if(name!=='jwoo-world-research')return;
    const revision=[],record=[],handoff=[],jumps=[],tap=context.createScriptProcessor(1024,1,1);
    const send=this.port.postMessage.bind(this.port);
    this.port.postMessage=(m,transfer)=>{
     if(m.type==='start'||m.type==='seek')jumps.push({kind:m.type,frame:m.frame,at:context.currentTime});
     if(m.type==='edit')revision.push({at:context.currentTime,peak:Math.max(...m.cents.map(Math.abs)),first:m.wet.findIndex(v=>v>0),last:m.wet.findLastIndex(v=>v>0)});
     const bytes=m.type==='prepare'?m.prepared.byteLength:0,result=send(m,transfer);
     if(bytes)handoff.push({bytes,detached:m.prepared.byteLength===0});return result;
    };
    tap.onaudioprocess=e=>{record.push({at:e.playbackTime,pcm:Array.from(e.inputBuffer.getChannelData(0))});};
    this.connect(tap);tap.connect(context.destination);
    window.pcmTaps.push({revision,record,handoff,jumps});
   }
  };
 });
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
   assert.ok(n>=24000&&n<=rate*(sectioned?60:longFixture?30:12),n);
   assert.equal(req.postDataJSON().modelId,voice.id);
   const signal=longFixture||sectioned?encodePcm16({rate:48000,channels:1,frames:Math.round(n*48000/rate),sample:i=>{
    const t=i/48000,hz=sectioned?(Math.floor(t/12)%2?261.626:220):i<n*24000/rate?220:261.626;
    return .14*Math.sin(2*Math.PI*hz*t+.15*Math.sin(t*20));
   }}):preparedTestWav(plan),src=readPcmWav(signal);
   wav=rate===src.rate?Buffer.from(signal):Buffer.from(encodePcm16({rate,channels:1,frames:n,sample:i=>{
    const f=i*src.rate/rate,k=Math.floor(f),a=src.sample(k),b=src.sample(Math.min(k+1,src.frames-1));return a+(b-a)*(f-k);
   }}));
   return route.fulfill({headers:cors,contentType:'audio/wav',body:wav});
  }
  if(url==='/analyze'){
   const bytes=req.postDataBuffer();assert.deepEqual(bytes,wav);
   return route.fulfill({headers:cors,contentType:'application/json',body:(await analysis.analyze(bytes)).body});
  }
  if(url==='/preview/prepare'){
   const bytes=req.postDataBuffer(),sha=createHash('sha256').update(bytes).digest('hex');
   if(sectioned){
    const original=readPcmWav(wav),window=monitorPreviewWindow(original,windowCursor),clip=readPcmWav(bytes);
    assert.ok(window.partial&&clip.frames===window.last-window.first&&clip.frames<original.frames);
    for(let i=0;i<clip.frames;i++)assert.equal(clip.sample(i),original.sample(i+window.first));
    prepareBytes.push(bytes.length);
   }else assert.deepEqual(bytes,wav);
   assert.equal(req.headers()['x-jwoo-source-sha'],sha);
   const f=await prepared.prepare(bytes,sha);
   return route.fulfill({headers:{...cors,'X-JWOO-Source-SHA':sha},contentType:'application/octet-stream',body:f.packed});
  }
  return route.fulfill({status:404,headers:cors});
 });
 const originalXml=await readFile(new URL('./J-WOO-Prepared-Test-Signal.musicxml',import.meta.url),'utf8');
 let xmlText=originalXml;
 if(longFixture||sectioned)xmlText=xmlText.replace('>100<','>20<').replace('tempo="100"','tempo="20"');
 if(sectioned){
  const extra=xmlText.match(/<measure number="2">[\s\S]*?<\/measure>/)[0];
  xmlText=xmlText.replace('</part>',extra.replace('number="2"','number="3"').replace('<step>C</step><octave>4</octave>','<step>A</step><octave>3</octave>')+extra.replace('number="2"','number="4"')+'</part>');
 }
 const xml=Buffer.from(xmlText);
 await page.goto(REVIEW_ORIGIN+'/?studio=desktop',{waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles({name:'fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:xml});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const d=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await d.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:20000});
 const canvas=d.locator('[data-analysis-canvas]');
 if(!sectioned&&!longFixture&&!guarded){
  const readTrace=()=>page.evaluate(()=>window.editorPitchStrokes.filter(s=>['#8e3929','#26774c','#b17635','#3153a0'].includes(s.color)));
  const area=await canvas.boundingBox(),bottom=Number(await canvas.getAttribute('data-pitch-bottom'));
  const x=area.x+area.width*.28,mid=area.y+(22+bottom)/2;
  for(const mode of ['drift','modulation']){
   await d.locator('[data-tuning-action='+mode+']').click();
   assert.equal(await canvas.getAttribute('data-pitch-trace'),'current');
   const base=(await readTrace()).filter(s=>s.color==='#8e3929');
   assert.equal(base.length,1);
   let anchor;
   for(const offset of [0,10,-10,20,-20,30,-30]){
    const y=mid+offset;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+27);
    await page.evaluate(()=>new Promise(requestAnimationFrame));
    const size=Number(await d.locator('[data-tuning-panel]').getAttribute('data-expression-preview-cents'));
    if(size>0.5){anchor=y;break;}
    await page.mouse.up();
   }
   assert.ok(anchor!==undefined,mode+' should update a voiced contour while held');
   const colors=(await readTrace()).map(s=>s.color);
   assert.equal(colors.filter(c=>c==='#8e3929').length,1);
   assert.equal(colors.includes('#26774c')||colors.includes('#b17635'),false);
   await page.mouse.move(x,anchor);await page.mouse.up();
   assert.equal(await d.locator('[data-tuning-panel]').getAttribute('data-tuning-edits'),'0');
  }
  await d.locator('[data-tuning-action=smart]').click();
  assert.equal(await canvas.getAttribute('data-pitch-trace'),'layers');
 }
 if(sectioned){
  const box=d.locator('[data-analysis-panel]'),live=d.locator('[data-studio-action=play-live]'),seek=d.locator('[data-studio-seek]');
  const goto=async t=>seek.evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));},t);
  const playing=async()=>page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:15000});
  const moved=async t=>page.waitForFunction(t=>{const p=Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition);return p>t+.09&&p<t+1;},t,{timeout:5000});
  await goto(windowCursor);
  await d.locator('[data-studio-action=play-latest]').click();
  await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited');
  assert.equal(prepareBytes.length,0);
  await d.locator('[data-studio-action=stop]').click();
  await goto(windowCursor);await live.click();await playing();await moved(windowCursor);
  await d.locator('[data-tuning-action=smart]').click();
  const area=await canvas.boundingBox(),height=await canvas.evaluate(c=>Number(c.dataset.pitchBottom));
  const x=area.x+48+27/48*(area.width-56),mid=area.y+(22+height)/2;
  for(const offset of [0,10,-10,20,-20,30,-30,40,-40]){
   await page.mouse.move(x,mid+offset);await page.mouse.down();
   if(await canvas.getAttribute('data-smart-gesture')==='captured')break;
   await page.mouse.up();
  }
  assert.equal(await canvas.getAttribute('data-smart-gesture'),'captured');
  await page.mouse.move(x,mid-68);await page.waitForFunction(()=>window.pcmTaps[0]?.revision.some(v=>v.peak>=100));
  const checked=await page.evaluate(async()=>{
   const {revision,record,handoff}=window.pcmTaps[0],r=revision.find(v=>v.peak>=100);
   await new Promise(resolve=>setTimeout(resolve,280));
   const hz=(lo,hi)=>{const a=record.filter(v=>v.at>=r.at+lo&&v.at<r.at+hi).flatMap(v=>v.pcm),ix=[];for(let i=1;i<a.length;i++)if(a[i-1]<=0&&a[i]>0)ix.push(i);return ix.length>4?(ix.length-1)*48000/(ix.at(-1)-ix[0]):0;};
   return {r,dry:hz(-.12,-.02),changed:hz(.13,.24),handoff:handoff[0]};
  });
  assert.ok(checked.r.first===0&&checked.r.last>=900&&checked.r.last<=960,JSON.stringify(checked));
  assert.ok(checked.dry>215&&checked.dry<225&&checked.changed>checked.dry*1.07,JSON.stringify(checked));
  assert.ok(checked.handoff.detached&&checked.handoff.bytes<23000000,JSON.stringify(checked));
  assert.equal(requests.filter(p=>p==='/tune').length,0);
  await page.mouse.up();
  assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit');
  await goto(34);await moved(34);assert.equal(prepareBytes.length,1);
  await goto(42);await page.waitForFunction(()=>!document.querySelector('[data-tuning-panel]')?.dataset.livePreview);
  assert.equal(Number(await box.getAttribute('data-studio-position')),42);
  windowCursor=42;await live.click();await playing();await moved(windowCursor);
  assert.equal(prepareBytes.length,2);assert.equal(await page.evaluate(()=>window.pcmTaps.length),2);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({duration:48,explicitOnly:true,windowBound:12,sourceRate,prepareBytes,offsetAndSeek:true,liveEdit:checked,physical:false}));
 }else{
  // Follow the ordinary user path: Space, then the integrated (smart) tool.
 await canvas.focus();await page.keyboard.press('Space');
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:10000});
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>.35,{},{timeout:5000});
 let priorTunes=0;
 if(guarded){
  await d.locator('[data-desktop-action=pitch]').click();
  const form=d.locator('[data-tuning-range]');
  await form.locator('summary').click();
  await form.locator('[data-tuning-range-edge=to]').fill('65');
  await form.locator('[data-tuning-range-apply]').click();
  await page.waitForFunction(()=>document.querySelector('[data-tuning-range] summary')?.textContent.includes('0–65%'));
  assert.equal(requests.filter(p=>p==='/tune').length,0);
  await d.locator('[data-tuning-action=tuned]').click();
  await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.tuningState==='error');
  priorTunes=requests.filter(p=>p==='/tune').length;assert.equal(priorTunes,1);
  await form.locator('summary').click();
  await d.locator('[data-desktop-action=details]').click();
 }
 await d.locator('[data-tuning-action=smart]').click();
 // The supplied score starts with one long A3 note. Find its drawn centre by
 // pointer hit-testing around the center line, without preselecting a pitch.
 const area=await canvas.boundingBox();
 const height=await canvas.evaluate(c=>Number(c.dataset.pitchBottom));
 const x=area.x+area.width*.27,mid=area.y+(22+height)/2;
 for(const offset of [0,10,-10,20,-20,30,-30]){
  await page.mouse.move(x,mid+offset);await page.mouse.down();
  if(await canvas.getAttribute('data-smart-gesture')==='captured')break;
  await page.mouse.up();
 }
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'captured');
 await page.mouse.move(x,mid-68);
 await page.waitForFunction(()=>window.pcmTaps[0]?.revision.some(v=>v.peak>=100));
 if(guarded){
  const last=await page.evaluate(()=>window.pcmTaps[0].revision.find(v=>v.peak>=100).last);
  assert.ok(last>70&&last<(longFixture?780:156),last);
 }
 await page.waitForTimeout(275);
 const before=await page.evaluate(()=>window.pcmTaps[0].revision.length);
 assert.equal(requests.filter(p=>p==='/tune').length,priorTunes);
 await page.mouse.up();
 await page.waitForTimeout(120);
 assert.equal(await page.evaluate(()=>window.pcmTaps[0].revision.length),before);
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit');
 const handoff=await page.evaluate(()=>window.pcmTaps[0].handoff);
 assert.equal(handoff.length,1);assert.ok(handoff[0].detached&&handoff[0].bytes>(longFixture?40000000:5000000));
 const pcmResult=await page.evaluate(()=>{
  const {revision,record}=window.pcmTaps[0];const at=revision.find(r=>r.peak>=100).at;
  function f(a,b){const x=record.filter(v=>v.at>=a&&v.at<b).flatMap(v=>v.pcm),ix=[];
   for(let i=1;i<x.length;i++)if(x[i-1]<=0&&x[i]>0)ix.push(i);
   if(ix.length<3)return null;const periods=ix.slice(1).map((v,i)=>v-ix[i]).sort((m,n)=>m-n);return 48000/periods[periods.length>>1];}
  return {dry:f(at-.15,at-.05),changed:f(at+.12,at+.23)};
 });
 assert.ok(pcmResult.dry&&pcmResult.changed&&pcmResult.changed>pcmResult.dry*1.07,JSON.stringify(pcmResult));
 assert.equal(requests.filter(p=>p==='/tune').length,priorTunes,'Mouse release must not render a WAV');
 // Seek across the first and second notes while the graph is still open.
 // Playhead and measured PCM must jump to the other note without reopening.
 await d.locator('[data-tuning-action=undo]').click();
 await page.waitForFunction(()=>window.pcmTaps[0].revision.at(-1)?.peak===0);
 const to=longFixture?14:3.05;
 const seek=d.locator('[data-studio-seek]');
 await seek.evaluate((e,t)=>{e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));},to);
 await page.waitForFunction(t=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>t+.12,to,{timeout:5000});
 const jumped=await page.evaluate(()=>{
  const {record,jumps}=window.pcmTaps[0];const j=jumps.find(x=>x.kind==='seek');
  const data=record.filter(v=>v.at>=j.at+.07&&v.at<j.at+.16).flatMap(v=>v.pcm),ix=[];
  for(let i=1;i<data.length;i++)if(data[i-1]<=0&&data[i]>0)ix.push(i);
  return {start:j.frame/48000,hz:ix.length>4?(ix.length-1)*48000/(ix.at(-1)-ix[0]):null};
 });
 assert.ok(Math.abs(jumped.start-to)<.003,jumped.start);
 assert.ok(jumped.hz>244&&jumped.hz<275,JSON.stringify(jumped));
 await page.mouse.click(area.x+area.width*.31,area.y+8);
 await page.waitForFunction(()=>window.pcmTaps[0].jumps.filter(x=>x.kind==='seek').length===2);
 const backward=await page.evaluate(()=>window.pcmTaps[0].jumps.at(-1).frame/48000);
 assert.ok(backward>.3&&backward<(longFixture?12:2.4),backward);
 assert.equal(await page.evaluate(()=>window.pcmTaps.length),1);
 assert.equal(requests.filter(r=>r==='/preview/prepare').length,1);
 assert.ok(!requests.some(r=>['/preview/open','/preview/step','/preview/close'].includes(r)));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({builtLocalReview:true,sourceRate,longFixture,guarded,runningPreparedRenderer:true,prepareCount:1,smartDragBeforeRelease:true,bufferTransferred:handoff[0].bytes,seekInSameGraph:{...jumped,backward},...pcmResult,nativeBrowserWindow:false,physicalLatencyMeasured:false}));
 }
}finally{await browser?.close();prepared.close();await site.close();}
