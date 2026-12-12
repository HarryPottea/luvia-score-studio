// Lightweight synthetic UI test; does not claim acoustic or native quality.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {encodePcm16} from '../src/vocal-workflow.js';
import {secondsAt} from '../src/vocal-core.js';
import {ANALYSIS_VERSION} from '../src/vocal-analysis.js';
const site='http://127.0.0.1:19474',local='http://127.0.0.1:19470';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','19474','--strictPort'],{stdio:'ignore'});
let browser;
try{
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(site)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
 browser=await chromium.launch({headless:true,...(process.env.JWOO_CHROMIUM?{executablePath:process.env.JWOO_CHROMIUM}:{}),args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage({viewport:{width:1366,height:768},acceptDownloads:true}),errors=[],requests=[];
 page.on('pageerror',e=>errors.push(String(e)));
 const voices=[{id:'fixture',label:'Synthetic only',gender:'여성',credit:'Fixture only',termsUrl:'https://example.invalid/',noteEditVersion:1,expressions:['pitch','vibrato','dyn','phoneme-timing','pexp']}];
 const cors={'access-control-allow-origin':site,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
 let wav,plan,tunedWav=null,timedWav=null,requestTune=[],requestTiming=[],analysisHz=329.62756,holdTuneObservation=null;
 await page.route(local+'/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(p==='/health')return route.fulfill({json:{engine:'jwoo-vocal',version:2,pairing:true,releaseVersion:'5.4',audioAnalysis:true,audioTuning:true,audioTiming:true},headers:cors});
  assert.equal(req.headers().authorization,'Bearer '+'x'.repeat(32));
  if(p==='/voices')return route.fulfill({json:{voices},headers:cors});
  if(p==='/render'){
   requests.push(p);plan=req.postDataJSON().plan;tunedWav=timedWav=null;
   const rate=16000,frames=Math.round(secondsAt(plan,plan.duration)*rate);
   wav=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>.15*Math.sin(2*Math.PI*329.62756*i/rate)}));
   return route.fulfill({status:200,contentType:'audio/wav',body:wav,headers:cors});
  }
  if(p==='/tune'){requests.push(p);const body=req.postDataBuffer(),size=body.readUInt32LE(0),meta=JSON.parse(body.subarray(4,4+size).toString());assert.deepEqual(body.subarray(4+size),wav);assert.equal(meta.sourceSha256,createHash('sha256').update(wav).digest('hex'));requestTune.push(meta);timedWav=null;const rate=16000,frames=(wav.length-44)/2;tunedWav=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>.12*Math.sin(2*Math.PI*analysisHz*i/rate)}));return route.fulfill({status:200,contentType:'audio/wav',body:tunedWav,headers:cors});}
  if(p==='/timing'){requests.push(p);const body=req.postDataBuffer(),size=body.readUInt32LE(0),meta=JSON.parse(body.subarray(4,4+size).toString()),base=tunedWav||wav;assert.deepEqual(body.subarray(4+size),base);assert.equal(meta.sourceSha256,createHash('sha256').update(base).digest('hex'));requestTiming.push(meta);const rate=16000,frames=(wav.length-44)/2;timedWav=meta.segments.some(s=>s.at!==s.start||s.length!==s.end-s.start)?Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>.08*Math.sin(2*Math.PI*analysisHz*i/rate)})):Buffer.from(base);return route.fulfill({status:200,contentType:'audio/wav',body:timedWav,headers:cors});}
  if(p==='/analyze'){
   requests.push(p);const bytes=req.postDataBuffer();assert.deepEqual(bytes,timedWav||tunedWav||wav);
   if(holdTuneObservation&&tunedWav&&!timedWav){const hold=holdTuneObservation;holdTuneObservation=null;await hold;}
   const rate=16000,samples=(bytes.length-44)/2;
   return route.fulfill({json:{version:ANALYSIS_VERSION,sourceSha256:createHash('sha256').update(bytes).digest('hex'),rate,samples,hopMs:10,frames:Array.from({length:Math.ceil(samples/(rate/100))},()=>[analysisHz,-.15,.15,.10])},headers:cors});
  }
  return route.fulfill({status:404,headers:cors});
 });
 const fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
 await page.goto(site+'/?studio=desktop',{waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles({name:'desktop.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]');
 const shot=async name=>{const dir=process.env.JWOO_UX_SCREENSHOTS;if(!dir)return;await mkdir(dir,{recursive:true});await page.screenshot({path:path.join(dir,name),animations:'disabled'});};
 assert.equal(await d.getAttribute('data-desktop-studio'),'true');
 await d.getByText('고급 · 수동 연결',{exact:true}).click();
 await d.locator('[data-token]').fill('x'.repeat(32));await d.locator('[data-connect]').click();
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 const persistent=await panel.locator('[data-analysis-canvas]').elementHandle();
 assert.ok(persistent);assert.equal(await panel.locator('[data-analysis-canvas]').isVisible(),true);
 assert.equal(await panel.locator('[data-analysis-canvas]').getAttribute('data-edit-target'),'input');
 assert.ok(Number(await panel.locator('[data-analysis-canvas]').getAttribute('data-plan-notes'))>0);
 assert.equal(await d.locator('.desktop-synthesis').isVisible(),false);
 await d.locator('[data-workspace-nav=editor]').click();
 const inputCanvas=panel.locator('[data-analysis-canvas]');
 const inputBounds=await inputCanvas.boundingBox(),ig=await inputCanvas.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart)}));
 assert.ok(inputBounds&&ig.h>=120&&Math.abs(ig.h-inputBounds.height)<=2);
 const inPoint=(sec,m)=>({x:inputBounds.x+(48+(sec-ig.start)/ig.span*(ig.w-56))*inputBounds.width/ig.w,y:inputBounds.y+(ig.bottom-(m-ig.min)/(ig.max-ig.min)*(ig.bottom-ig.top))*inputBounds.height/ig.h});
 const toolsFit=async()=>{await page.waitForFunction(()=>{const t=document.querySelector('.jwoo-vocal-dialog .vw-analysis-tools');return t&&t.scrollWidth<=t.clientWidth+2&&[...t.querySelectorAll('button')].filter(e=>e.getClientRects().length).every(e=>{const r=e.getBoundingClientRect(),p=t.getBoundingClientRect();return r.left>=p.left-2&&r.right<=p.right+2;});});};
 await toolsFit();await shot('01-input-1366.png');
 const lyricPoint=inPoint(.75,64);await page.mouse.dblclick(lyricPoint.x,lyricPoint.y);await panel.locator('[data-plan-lyric]').fill('빛');await panel.locator('.vw-plan-lyric button[type=submit]').click();
 await panel.locator('[data-plan-tool=pen]').click();
 const pp=inPoint(.57,64),pe=inPoint(.92,65);await page.mouse.move(pp.x,pp.y);await page.mouse.down();await page.mouse.move(pe.x,pe.y,{steps:10});await page.mouse.up();
 await panel.locator('[data-plan-tool=smart]').click();
 const beforeView=await panel.locator('[data-analysis-canvas]').evaluate(c=>({min:c.dataset.pitchMin,max:c.dataset.pitchMax,span:Number(c.dataset.viewSpan),start:c.dataset.viewStart}));
 await d.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:20000});
 assert.deepEqual(requests,['/render','/analyze']);assert.equal(plan.notes[0].edit.lyric,'빛');assert.ok(plan.notes[0].edit.pitch.length>=2&&plan.notes[0].edit.pitch.some(p=>p.cents>30));
 console.log('PASS_DESKTOP_DIRECT_PLAN lyricPayload=true pitchPayload=true actualPointer=true nativeQuality=false');
 assert.equal(await d.getAttribute('data-desktop-editor'),'actual');
 assert.equal(await d.locator('.desktop-synthesis').isVisible(),false);
 assert.equal(await d.locator('[data-timing-canvas]').isVisible(),false);
 assert.equal(await d.locator('[data-analysis-canvas]').isVisible(),true);
 assert.equal(await panel.locator('[data-analysis-canvas]').evaluate((c,old)=>c===old,persistent),true);
 const afterView=await panel.locator('[data-analysis-canvas]').evaluate(c=>({min:c.dataset.pitchMin,max:c.dataset.pitchMax,span:Number(c.dataset.viewSpan),start:c.dataset.viewStart}));assert.equal(afterView.min,beforeView.min);assert.equal(afterView.max,beforeView.max);assert.equal(afterView.start,beforeView.start);assert.ok(Math.abs(afterView.span-beforeView.span)<.001);
 assert.equal(await d.getAttribute('data-desktop-settings'),'closed');
 assert.equal(await d.getAttribute('data-desktop-presentation'),'logic-ivory');
 const trackRect=await d.locator('.desktop-track-overview [data-desktop-overview]').boundingBox();
 const transportRect=await d.locator('.vw-studio-transport').boundingBox();
 const palette=await d.evaluate(root=>({header:getComputedStyle(root.querySelector('.vw-header')).backgroundColor,ink:getComputedStyle(root.querySelector('.vw-studio-inspector')).color,canvas:[...root.querySelector('[data-analysis-canvas]').getContext('2d').getImageData(1,1,1,1).data]}));
 assert.equal(palette.header,'rgb(34, 36, 38)');assert.equal(palette.ink,'rgb(237, 233, 223)');assert.deepEqual(palette.canvas,[236,232,219,255]);
 assert.ok(trackRect&&transportRect&&trackRect.width>600&&trackRect.y+trackRect.height<=transportRect.y);

 assert.equal(await d.locator('[data-tuning-panel]').getAttribute('data-tuning-mode'),'smart');
 const dimensions=await d.evaluate(x=>Object.fromEntries(['.vw-body','.vw-center','[data-workspace-section=editor]','.vw-analysis'].map(s=>{const e=x.querySelector(s);return [s,{h:e.clientHeight,scroll:e.scrollHeight}]})));
 for(const [selector,v] of Object.entries(dimensions))assert.ok(v.scroll<=v.h+2,selector+' unexpectedly overflows '+JSON.stringify(v));
 for(const selector of ['[data-studio-action=play-latest]','[data-studio-seek]','[data-analysis-canvas]','[data-tuning-action=smart]','[data-timing-action=split]','[data-desktop-action=timing]']){
  const rect=await d.locator(selector).boundingBox();assert.ok(rect&&rect.y>=0&&rect.y+rect.height<=768,selector+' outside viewport');
 }
 // Exercise real pointer events on the engine-backed analysis surface (synthetic bridge only).
 const cv=panel.locator('[data-analysis-canvas]'),bounds=await cv.boundingBox();assert.ok(bounds);
 const span0=Number(await cv.getAttribute('data-view-span')),h0=Number(await cv.getAttribute('data-block-height'));
 const p0=Number(await panel.getAttribute('data-studio-position'));
 const cx=bounds.x+bounds.width*.5,cy=bounds.y+bounds.height*.36;
 await page.mouse.move(cx,cy);await page.keyboard.down('Control');await page.mouse.wheel(0,-740);await page.keyboard.up('Control');
 await page.waitForFunction(s=>Number(document.querySelector('[data-analysis-canvas]').dataset.viewSpan)<=s/4,span0);
 await page.mouse.move(cx,cy);await page.keyboard.down('Alt');await page.mouse.wheel(0,-400);await page.keyboard.up('Alt');
 await page.waitForFunction(h=>Number(document.querySelector('[data-analysis-canvas]').dataset.blockHeight)>=h*2,h0);
 assert.equal(Number(await panel.getAttribute('data-studio-position')),p0);
 for(const axis of ['time','pitch'])await panel.locator('[data-desktop-zoom="'+axis+'"]').evaluate(e=>{e.value=e.max;e.dispatchEvent(new Event('input',{bubbles:true}));});
 const tight=await cv.evaluate(c=>({t:Number(c.dataset.viewSpan),p:Number(c.dataset.pitchMax)-Number(c.dataset.pitchMin)}));
 assert.ok(tight.t<=.09&&tight.t<span0/8&&tight.p<=1.01,JSON.stringify(tight));
 await panel.locator('[data-desktop-view-fit]').click();
 assert.ok(Math.abs(Number(await cv.getAttribute('data-view-span'))-span0)<1e-7);
 assert.ok(Math.abs(Number(await cv.getAttribute('data-block-height'))-h0)<1e-7);
 const b=await cv.boundingBox(),w=Math.max(280,await cv.evaluate(e=>e.clientWidth));
 const sx=u=>b.x+(48+u*(w-56))*b.width/w,sy=b.y+8*b.height/Number(await cv.getAttribute('data-logical-height'));
 await page.mouse.move(sx(.2),sy);await page.mouse.down();await page.mouse.move(sx(.45),b.y+b.height*.4,{steps:6});
 assert.ok(Math.abs(Number(await panel.getAttribute('data-studio-position'))-.45*span0)<span0*.015);
 await page.mouse.move(sx(.65),b.y+b.height*.6,{steps:6});await page.mouse.up();
 assert.ok(Math.abs(Number(await panel.getAttribute('data-studio-position'))-.65*span0)<span0*.015);
 console.log('PASS_DESKTOP_UX_NAVIGATION actualPointer=true horizontalScale>=4 verticalScale>=2 cursorPreserved=true capturedRulerDrag=true nativeQuality=false');
 // Direct playhead in a blank lane; the underlying note remains the priority when they overlap.
 await page.mouse.move(sx(.65),b.y+Number(await cv.getAttribute('data-pitch-top'))+10);await page.mouse.down();await page.mouse.move(sx(.8),b.y+b.height*.4,{steps:6});await page.mouse.up();assert.ok(Math.abs(Number(await panel.getAttribute('data-studio-position'))-.8*span0)<span0*.015);
 await panel.locator('[data-desktop-fit-selection]').click();assert.ok(Number(await cv.getAttribute('data-view-span'))<span0);const ov=panel.locator('[data-desktop-overview]');await ov.scrollIntoViewIfNeeded();const ob=await ov.boundingBox();const oldStart=Number(await cv.getAttribute('data-view-start'));await page.mouse.click(ob.x+ob.width*.92,ob.y+ob.height/2);assert.ok(Number(await cv.getAttribute('data-view-start'))>oldStart);await panel.locator('[data-desktop-view-fit]').click();console.log('PASS_DESKTOP_OVERVIEW_PLAYHEAD fitSelection=true overviewPointer=true blankLineDrag=true');
 await d.locator('[data-workspace-nav=editor]').click();
 await panel.locator('[data-studio-seek]').evaluate(x=>{x.value='.25';x.dispatchEvent(new Event('input',{bubbles:true}));});
 await d.locator('[data-desktop-action=actual]').focus();await page.keyboard.press('Space');
 const t=d.locator('[data-timing-panel]');
 try{await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited',{},{timeout:5000});}catch(e){throw new Error('Playback did not start: '+await d.locator('[data-timing-status]').textContent(),{cause:e});}
 assert.ok(Math.abs(Number(await t.getAttribute('data-timing-start'))-.25)<.011);
 assert.equal(await t.getAttribute('data-timing-loop'),'false');
 await page.keyboard.press('Space');assert.equal(await t.getAttribute('data-timing-playing'),null);
 await page.keyboard.press('Home');assert.equal(Number(await panel.getAttribute('data-studio-position')),0);
 await panel.locator('[data-studio-action=audition-note]').click();
 try{await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited',{},{timeout:5000});}catch(e){throw new Error('Playback did not start: '+await d.locator('[data-timing-status]').textContent(),{cause:e});}
 assert.equal(await t.getAttribute('data-timing-loop'),'false');
 assert.equal(await t.getAttribute('data-timing-buffer-reused'),'true');
 assert.ok(Math.abs(Number(await t.getAttribute('data-timing-start'))-secondsAt(plan,plan.notes[0].position))<.011);
 await panel.locator('[data-studio-action=stop]').click();
 await d.locator('[data-desktop-action=timing]').click();
 assert.equal(await t.isVisible(),true);assert.equal(await d.locator('[data-tuning-panel]').isVisible(),false);
 await d.locator('[data-workspace-nav=export]').click();assert.equal(await d.locator('[data-download]').isVisible(),true);
 const event=page.waitForEvent('download');await d.locator('[data-download]').click();const download=await event;
 assert.deepEqual(await readFile(await download.path()),wav);
 await d.locator('[data-desktop-action=settings]').click();
 await d.locator('[data-desktop-action=input]').click();assert.equal(await d.locator('.desktop-synthesis').isVisible(),false);assert.equal(await panel.isVisible(),true);assert.equal(await panel.locator('[data-analysis-canvas]').evaluate((c,old)=>c===old,persistent),true);assert.equal(await panel.locator('[data-analysis-canvas]').getAttribute('data-edit-target'),'input');
 await d.locator('[data-desktop-action=actual]').click();assert.equal(await panel.isVisible(),true);assert.equal(await panel.locator('[data-analysis-canvas]').evaluate((c,old)=>c===old,persistent),true);assert.deepEqual(requests,['/render','/analyze']);
 await toolsFit();await shot('02-actual-1366.png');
 if(process.env.JWOO_UX_SCREENSHOTS){await page.setViewportSize({width:1920,height:1080});await page.waitForFunction(()=>{const d=document.querySelector('.jwoo-vocal-dialog'),c=document.querySelector('[data-analysis-canvas]');return d?.dataset.desktopEditor==='actual'&&document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready'&&c?.clientWidth>1200&&c.clientHeight>400&&Math.abs(c.clientHeight-Number(c.dataset.logicalHeight))<=2;});await toolsFit();await shot('03-actual-1920.png');await page.setViewportSize({width:1366,height:768});await page.waitForFunction(()=>{const c=document.querySelector('[data-analysis-canvas]');return c?.clientWidth<1300&&Math.abs(c.clientHeight-Number(c.dataset.logicalHeight))<=2;});}
 console.log('PASS_DESKTOP_PERSISTENT_CANVAS beforeAfterGeneration=true sameDOM=true targetSwitch=true viewportPreserved=true nativeQuality=false');
 // Verify real runtime settings save/reopen and stale-original separation using the existing bridge.
 const detailButton=d.locator('[data-desktop-action=details]');
 await detailButton.focus();
 assert.equal(await detailButton.getAttribute('aria-expanded'),'true');
 await page.keyboard.press('Space');
 assert.equal(await detailButton.getAttribute('aria-expanded'),'false');
 await page.keyboard.press('Space');
 assert.equal(await detailButton.getAttribute('aria-expanded'),'true');
 const inspectorRect=await d.locator('.vw-studio-inspector').boundingBox(),plotRect=await d.locator('.vw-studio-plot').boundingBox();
 assert.ok(inspectorRect&&plotRect&&plotRect.x+plotRect.width<=inspectorRect.x+1);
 console.log('PASS_LOGIC_DESKTOP_LAYOUT overviewAboveTransport=true inspectorRight=true keyboardDetails=true');
 await d.locator('[data-desktop-action=timing]').click();
 await d.locator('[data-workspace-nav=project]').click();
 const saveEvent=page.waitForEvent('download');await d.locator('[data-save-project]').click();const saved=await saveEvent;
 const savedBytes=await readFile(await saved.path()),savedProject=JSON.parse(savedBytes.toString('utf8')),savedView=savedProject.workflow.desktopView;assert.ok(savedView);assert.equal(savedView.target,'actual');assert.equal(savedView.details,true);assert.equal(savedView.detail,'timing');
 await d.locator('[data-workspace-nav=score]').click();
 const bpm=d.locator('[data-bpm]'),bpm0=Number(await bpm.inputValue());await bpm.fill(String(bpm0+1));await bpm.dispatchEvent('change');
 await page.waitForFunction(()=>document.querySelector('.jwoo-vocal-dialog').dataset.staleAudioCount==='1');
 assert.equal(await d.locator('[data-logic]').isDisabled(),true);assert.equal(await d.locator('[data-download]').isDisabled(),true);
 await d.locator('[data-workspace-nav=project]').click();
 const prev=d.locator('[data-desktop-archive] [data-archive-action=source]');assert.equal(await prev.count(),1);
 const oldEvent=page.waitForEvent('download');await prev.click();assert.deepEqual(await readFile(await (await oldEvent).path()),wav);
 await d.locator('[data-load-project]').setInputFiles({name:'viewport.json',mimeType:'application/json',buffer:savedBytes});
 await d.locator('[data-project-restore]').click();
 await page.waitForFunction(()=>document.querySelector('[data-project-status]').textContent.includes('프로젝트 복원 완료'));
 await page.waitForFunction(()=>document.querySelector('.jwoo-vocal-dialog').dataset.desktopDetails==='open');
 const restoredView=await cv.evaluate(c=>({span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart),minMidi:Number(c.dataset.pitchMin),maxMidi:Number(c.dataset.pitchMax)}));
 for(const k of Object.keys(restoredView))assert.ok(Math.abs(restoredView[k]-savedView[k])<.02,k+' viewport mismatch');
 assert.equal(await d.getAttribute('data-desktop-editor'),'input'); // settings-only file must not invent audio
 assert.deepEqual(requests,['/render','/analyze']);
 console.log('PASS_DESKTOP_VIEW_AND_STALE_ORIGINAL savedView=true restoredView=true priorWavExact=true staleExportBlocked=true noRerender=true');
 await d.locator('[data-workspace-nav=editor]').click();
 await d.locator('[data-desktop-action=details]').click();
 await page.setViewportSize({width:1920,height:1080});
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-canvas]').dataset.logicalHeight)>400);
 const full=await cv.boundingBox();assert.ok(full&&full.height>400&&full.width>1200&&full.y+full.height<=1080);
 await page.screenshot({path:'jwoo-ux-runtime-fhd.png'});
 const waveButton=panel.locator('[data-desktop-waveform]'),beforeWave=Number(await cv.getAttribute('data-pitch-bottom')),beforeWaveCursor=await panel.getAttribute('data-studio-position');await waveButton.click();assert.equal(await cv.getAttribute('data-wave-collapsed'),'true');assert.ok(Number(await cv.getAttribute('data-pitch-bottom'))>beforeWave+20);assert.equal(await panel.getAttribute('data-studio-position'),beforeWaveCursor);await waveButton.click();assert.ok(Math.abs(Number(await cv.getAttribute('data-pitch-bottom'))-beforeWave)<2);console.log('PASS_DESKTOP_WAVEFORM_COLLAPSE actualPointer=true pitchSpaceIncreased=true cursorPreserved=true');
 await toolsFit();await shot('05-input-1920.png');
 console.log('PASS_DESKTOP_ADAPTIVE_GEOMETRY fhd=true responsiveCanvas=true');
 // A different score and a measured F0 outside the previous viewport reproduce the inaccessible-note path.
 await d.locator('[data-close]').click();
 const newScore=Buffer.from(fixture.toString().replace('<octave>4</octave>','<octave>3</octave>'));await page.locator('#file-input').setInputFiles({name:'lower.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:newScore});await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-canvas]')?.dataset.pitchMax)<64);
 analysisHz=82.40689; // measured E2, deliberately an octave below planned E3
 await page.setViewportSize({width:1024,height:640});await d.locator('[data-render]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready'&&document.querySelector('.jwoo-vocal-dialog')?.dataset.desktopEditor==='actual'&&document.querySelector('.jwoo-vocal-dialog')?.dataset.desktopSettings==='closed');
 await page.waitForFunction(()=>{const c=document.querySelector('[data-analysis-canvas]');return Math.abs(c.clientHeight-Number(c.dataset.logicalHeight))<=2;});
 const g=await cv.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart)}));assert.ok(g.min<40&&g.max>40);const cb=await cv.boundingBox();const px=cb.x+(48+(.75-g.start)/g.span*(g.w-56))*cb.width/g.w,py=cb.y+(g.bottom-(40-g.min)/(g.max-g.min)*(g.bottom-g.top))*cb.height/g.h,dy=(g.bottom-g.top)/(g.max-g.min)*cb.height/g.h;
 const hit=await page.evaluate(({x,y})=>{const e=document.elementFromPoint(x,y),c=document.querySelector('[data-analysis-canvas]'),r=c.getBoundingClientRect();return {canvas:e===c,element:e?.tagName,cls:e?.className,box:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{w:innerWidth,h:innerHeight}};},{x:px,y:py});assert.ok(hit.canvas,JSON.stringify(hit));assert.ok(cb.height>=170&&cb.y+cb.height<=640,JSON.stringify(hit));
 await page.mouse.move(px,py);await page.mouse.down();await page.mouse.move(px,py-dy,{steps:8});await page.mouse.up();assert.equal(await cv.getAttribute('data-smart-gesture'),'pitch-commit');await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.tuningState==='ready');assert.equal(requestTune.length,1);assert.ok(Math.abs(requestTune[0].edits[0].edit.center-100)<=10);assert.deepEqual(requests.slice(-4),['/render','/analyze','/tune','/analyze']);assert.notDeepEqual(tunedWav,wav);
 console.log('PASS_DESKTOP_MEASURED_PITCH_DRAG newScore=true measuredVisible=true compactViewport=true exactSource=true actualPointer=true syntheticOutput=true');
 const retiredSource=Buffer.from(wav),retiredEdited=Buffer.from(tunedWav);await d.locator('[data-workspace-nav=score]').click();const changedBpm=d.locator('[data-bpm]');await changedBpm.fill(String(Number(await changedBpm.inputValue())+1));await changedBpm.dispatchEvent('change');await page.waitForFunction(()=>document.querySelector('.jwoo-vocal-dialog').dataset.protectedAudioCount==='1');assert.equal(await d.locator('[data-logic]').isDisabled(),true);await d.locator('[data-workspace-nav=project]').click();const protectedRow=d.locator('[data-desktop-archive] [data-archive-id]').filter({has:page.locator('[data-archive-action=edited]')});assert.equal(await protectedRow.count(),1);for(const [key,expected] of [['source',retiredSource],['edited',retiredEdited]]){const ev=page.waitForEvent('download');await protectedRow.locator('[data-archive-action='+key+']').click();assert.deepEqual(await readFile(await (await ev).path()),expected);}
 console.log('PASS_DESKTOP_EDITED_ARCHIVE_UI sourceExact=true editedExact=true staleExportBlocked=true syntheticOutput=true');
 // Two fixed score notes: actual marquee and a single grouped pitch request.
 await d.locator('[data-close]').click();await page.setViewportSize({width:1366,height:768});const multi=Buffer.from(fixture.toString().replace('<octave>4</octave>','<octave>3</octave>').replace('<note><rest/><duration>8</duration><type>half</type></note>','<note><pitch><step>E</step><octave>3</octave></pitch><duration>8</duration><type>half</type><lyric number="1"><text>빛</text></lyric></note>'));await page.locator('#file-input').setInputFiles({name:'multi.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:multi});await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));await page.locator('.jwoo-vocal-launch').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-canvas]').dataset.planNotes==='2');await d.locator('[data-render]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]').dataset.analysisState==='ready'&&document.querySelector('.jwoo-vocal-dialog').dataset.desktopSettings==='closed');await panel.locator('[data-desktop-view-fit]').click();const mg=await cv.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart)})),mb=await cv.boundingBox();const mp=(sec,m)=>({x:mb.x+(48+(sec-mg.start)/mg.span*(mg.w-56))*mb.width/mg.w,y:mb.y+(mg.bottom-(m-mg.min)/(mg.max-mg.min)*(mg.bottom-mg.top))*mb.height/mg.h});const m0=mp(.25,42),m1=mp(1.99,38);await page.mouse.move(m0.x,m0.y);await page.mouse.down();await page.mouse.move(m1.x,m1.y,{steps:8});await page.mouse.up();assert.equal(await panel.locator('[data-desktop-selection-count]').getAttribute('data-count'),'2');const m2=mp(.75,40),m3=mp(.75,41);await page.mouse.move(m2.x,m2.y);await page.mouse.down();await page.mouse.move(m3.x,m3.y,{steps:8});await page.mouse.up();await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]').dataset.tuningState==='ready');assert.equal(requestTune.length,2);assert.equal(requestTune.at(-1).edits.length,2);for(const e of requestTune.at(-1).edits)assert.ok(Math.abs(e.edit.center-100)<=10);console.log('PASS_DESKTOP_MULTI_PITCH actualMarquee=true singleGroupedRequest=true twoEdits=true syntheticOutput=true');
 const gm0=mp(.75,41),gm1=mp(.65,41);await page.mouse.move(gm0.x,gm0.y);await page.mouse.down();await page.mouse.move(gm1.x,gm1.y,{steps:8});await page.mouse.up();assert.equal(await cv.getAttribute('data-smart-gesture'),'group-timing-commit');await page.waitForFunction(()=>document.querySelector('[data-timing-panel]').dataset.timingState==='ready');assert.equal(requestTiming.length,1);const segs=requestTiming[0].segments;assert.equal(segs.length,2);for(const s of segs)assert.equal(s.at-s.start,-1600);assert.equal(await panel.locator('[data-desktop-selection-count]').getAttribute('data-count'),'2');assert.deepEqual(requests.slice(-2),['/timing','/analyze']);
 // Attempt an out-of-bounds group movement: no native request or history mutation.
 const reject0=mp(.65,41),reject1=mp(.05,41);await page.mouse.move(reject0.x,reject0.y);await page.mouse.down();await page.mouse.move(reject1.x,reject1.y,{steps:8});await page.mouse.up();assert.equal(await cv.getAttribute('data-smart-gesture'),'group-timing-blocked');assert.equal(requestTiming.length,1);assert.equal(await d.locator('[data-timing-panel]').getAttribute('data-timing-state'),'ready');
 await d.locator('[data-workspace-nav=project]').click();const sessionEvent=page.waitForEvent('download');await d.locator('[data-save-session]').click();const sessionBytes=await readFile(await (await sessionEvent).path());const {unpackSession}=await import('../src/vocal-session.js');const packed=await unpackSession(new Blob([sessionBytes]));assert.deepEqual(packed.project.workflow.desktopView.selection,[0,1]);assert.deepEqual(Buffer.from(packed.assets['single-timing']),timedWav);
 // Explicitly release only the earlier synthetic fixture archive to reserve a safe slot.
 page.once('dialog',dialog=>dialog.accept());await d.locator('[data-desktop-archive] [data-archive-id]').filter({has:page.locator('[data-archive-action=edited]')}).locator('[data-archive-action=release]').click();assert.equal(await d.getAttribute('data-protected-audio-count'),'0');const beforeRestore=requests.length;await d.locator('[data-load-project]').setInputFiles({name:'group.jwoo',mimeType:'application/octet-stream',buffer:sessionBytes});await d.locator('[data-project-restore]').click();await page.waitForFunction(()=>document.querySelector('[data-project-status]').textContent.includes('음원 프로젝트 복원 완료'));await page.waitForFunction(()=>document.querySelector('[data-desktop-selection-count]').dataset.count==='2');assert.equal(requests.length,beforeRestore);assert.equal(await d.locator('[data-timing-panel]').getAttribute('data-timing-sha'),createHash('sha256').update(timedWav).digest('hex'));console.log('PASS_DESKTOP_GROUP_TIMING_SELECTION atomicMove=true invalidGroupBlocked=true twoNotes=true sessionSelectionRestored=true exactOutput=true noRerender=true syntheticOutput=true');
 // Explicit local checkpoint: cross-page restore from the same isolated profile,
 // no engine render or analysis and no promotion of archived WAV to current.
 await d.locator('[data-workspace-nav=project]').click();if(await d.getAttribute('data-desktop-settings')!=='project')await d.locator('[data-workspace-nav=project]').click();await d.locator('[data-archive-checkpoint=save]').click();await page.waitForFunction(()=>document.querySelector('[data-archive-checkpoint-status]')?.textContent.includes('저장 및 해시 검증 완료'));const durableSource=Buffer.from(wav),durableEdited=Buffer.from(timedWav),priorRequests=requests.length;
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('.jwoo-vocal-launch').click();await d.locator('[data-workspace-nav=project]').click();await d.locator('[data-archive-checkpoint=load]').click();await page.waitForFunction(()=>document.querySelector('[data-archive-checkpoint-status]')?.textContent.includes('복원 완료'));assert.equal(await d.getAttribute('data-protected-audio-count'),'1');const durableRow=d.locator('[data-desktop-archive] [data-archive-id]').filter({has:page.locator('[data-archive-action=edited]')});for(const [action,expected] of [['source',durableSource],['edited',durableEdited]]){const ev=page.waitForEvent('download');await durableRow.locator('[data-archive-action='+action+']').click();assert.deepEqual(await readFile(await (await ev).path()),expected);}assert.equal(requests.length,priorRequests);assert.ok(await d.locator('[data-logic]').isDisabled());console.log('PASS_DESKTOP_DURABLE_ARCHIVE explicitCheckpoint=true reloadRestore=true sourceExact=true editedExact=true staleOnly=true noRerender=true');
 // New note in the vocal-only plan, with existing note expression identity preserved.
 await d.locator('[data-close]').click();await page.locator('#file-input').setInputFiles({name:'create.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));await page.locator('.jwoo-vocal-launch').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-canvas]')?.dataset.planNotes==='1');
 if(!(await d.locator('[data-plan-tool=create]').isEnabled())){await d.locator('[data-workspace-nav=library]').click();await d.getByText('고급 · 수동 연결',{exact:true}).click();await d.locator('[data-token]').fill('x'.repeat(32));await d.locator('[data-connect]').click();await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));}
 await d.locator('[data-workspace-nav=editor]').click();await panel.locator('[data-desktop-view-fit]').click();
 async function np(sec,m){const g=await cv.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart)})),r=await cv.boundingBox();return {x:r.x+(48+(sec-g.start)/g.span*(g.w-56))*r.width/g.w,y:r.y+(g.bottom-(m-g.min)/(g.max-g.min)*(g.bottom-g.top))*r.height/g.h};}
 async function addDrag(a,b,m){await panel.locator('[data-plan-tool=create]').click();const p=await np(a,m),q=await np(b,m);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(q.x,q.y,{steps:8});await page.mouse.up();}
 const oldPoint=await np(.75,64);await page.mouse.dblclick(oldPoint.x,oldPoint.y);await panel.locator('[data-plan-lyric]').fill('별');await panel.locator('.vw-plan-lyric button[type=submit]').click();await addDrag(.125,.375,62);assert.equal(await cv.getAttribute('data-plan-creation'),'committed');assert.equal(await cv.getAttribute('data-plan-notes'),'2');
 await panel.locator('[data-plan-history=undo]').click();assert.equal(await cv.getAttribute('data-plan-notes'),'1');await panel.locator('[data-plan-history=redo]').click();assert.equal(await cv.getAttribute('data-plan-notes'),'2');await addDrag(.25,.625,62);assert.equal(await cv.getAttribute('data-plan-creation'),'blocked');assert.equal(await cv.getAttribute('data-plan-notes'),'2');await panel.locator('[data-plan-tool=smart]').click();
 const newPoint=await np(.25,62);await page.mouse.dblclick(newPoint.x,newPoint.y);await panel.locator('[data-plan-lyric]').fill('빛');await panel.locator('.vw-plan-lyric button[type=submit]').click();await toolsFit();await shot('04-added-note-1366.png');
 await d.locator('[data-workspace-nav=project]').click();const addSave=page.waitForEvent('download');await d.locator('[data-save-project]').click();const addBytes=await readFile(await (await addSave).path()),addJson=JSON.parse(addBytes);assert.equal(addJson.singleEdits[0].addedNotes.length,1);assert.equal(addJson.singleEdits[0].edits.find(e=>e.index===0).edit.lyric,'빛');assert.equal(addJson.singleEdits[0].edits.find(e=>e.index===1).edit.lyric,'별');assert.equal((addJson.score.xml.match(/<pitch>/g)||[]).length,1);
 await d.locator('[data-load-project]').setInputFiles({name:'added.json',mimeType:'application/json',buffer:addBytes});await d.locator('[data-project-restore]').click();await page.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent.startsWith('프로젝트 복원 완료'));assert.equal(await cv.getAttribute('data-plan-notes'),'2');await d.locator('[data-render]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready');assert.equal(plan.notes.length,2);assert.equal(plan.notes[0].edit.lyric,'빛');assert.equal(plan.notes[1].edit.lyric,'별');console.log('PASS_DESKTOP_VOCAL_NOTE_CREATE actualPointer=true undoRedo=true overlapBlocked=true editIdentityPreserved=true sourceScoreUnchanged=true projectRestore=true renderPayload=true syntheticOutput=true');
 // A moved note must remain editable at its displayed position even when
 // that point used to be an empty source region. Exercise real DOM pointers.
 await panel.locator('[data-desktop-view-fit]').click();
 const beforeMovedTiming=requestTiming.length,beforeMovedPitch=requestTune.length;
 const sm=await np(.75,40),dm=await np(.95,40);
 await page.mouse.move(sm.x,sm.y);await page.mouse.down();await page.mouse.move(dm.x,dm.y,{steps:8});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]').dataset.studioFinal==='true');
 assert.equal(requestTiming.length,beforeMovedTiming+1);
 assert.ok(requestTiming.at(-1).segments.some(s=>s.at-s.start===3200));
 await d.locator('[data-tuning-action=center]').click();
 const mpa=await np(1.12,40),mpb=await np(1.12,41);
 await page.mouse.move(mpa.x,mpa.y);await page.mouse.down();await page.mouse.move(mpb.x,mpb.y,{steps:8});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]').dataset.tuningState==='ready');
 assert.equal(requestTune.length,beforeMovedPitch+1);
 assert.equal(await panel.getAttribute('data-studio-final'),'false');
 assert.deepEqual(requestTune.at(-1).edits.map(x=>x.index),[1]);
 assert.ok(Math.abs(requestTune.at(-1).edits[0].edit.center-100)<=10);
 console.log('PASS_DESKTOP_DESTINATION_CENTER movedActualPointer=true correctImmutableNote=true syntheticOutput=true');
 // Distinct direct tools change only their own field and render once per
 // committed gesture. The curve tool must not clear either expression setting.
 const startTuningCount=requestTune.length;
 for(const [tool,to,value] of [['drift',42,150],['modulation',40,50]]){
  const b=d.locator('[data-tuning-action='+tool+']');await b.click();assert.equal(await b.getAttribute('aria-pressed'),'true');
  const start=await np(.75,41),end=await np(.75,to),n=requestTune.length;
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:8});
  assert.equal(requestTune.length,n);
  const tunePanel=d.locator('[data-tuning-panel]');
  assert.equal(await tunePanel.getAttribute('data-expression-preview-cents'),'0.00','flat contour should show negligible impact while dragging');
  let finishObservation;
  if(tool==='drift')holdTuneObservation=new Promise(resolve=>{finishObservation=resolve;});
  await page.mouse.up();
  if(finishObservation){
   await page.waitForFunction(()=>document.querySelector('[data-tuning-audio]').dataset.version==='tuned'&&document.querySelector('[data-tuning-status]').textContent.includes('실제 피치곡선 확인 중'));
   assert.equal(await tunePanel.getAttribute('data-tuning-state'),'processing');
   assert.equal(await tunePanel.locator('[data-tuning-action=save]').isEnabled(),false);
   finishObservation();
  }
  await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]').dataset.tuningState==='ready');
  assert.equal(await tunePanel.getAttribute('data-expression-preview-cents'),null);
  assert.equal(requestTune.length,n+1);
  const edit=requestTune.at(-1).edits.find(e=>e.index===1)?.edit;assert.ok(edit);
  assert.equal(edit[tool],value);assert.equal(edit.center,100);
  if(tool==='modulation')assert.equal(edit.drift,150);
 }
 await d.locator('[data-tuning-action=pen]').click();
 const ep=await np(.65,41.2),eq=await np(.9,41.5);
 await page.mouse.move(ep.x,ep.y);await page.mouse.down();await page.mouse.move(eq.x,eq.y,{steps:8});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]').dataset.tuningState==='ready');
 assert.equal(requestTune.length,startTuningCount+3);
 const pitchEdit=requestTune.at(-1).edits.find(e=>e.index===1).edit;
 assert.ok(pitchEdit.curve.length>=2);assert.equal(pitchEdit.center,100);assert.equal(pitchEdit.drift,150);assert.equal(pitchEdit.modulation,50);
 console.log('PASS_DESKTOP_INDEPENDENT_DRIFT_MODULATION_PEN oneRequestPerCommit=true valuesPreserved=true syntheticOutput=true');
 // Split/merge affect timing regions only; resizing hit targets and undo
 // order must remain correct even when acting from the pitch toolbar.
 const waitTiming=()=>page.waitForFunction(()=>document.querySelector('[data-timing-panel]').dataset.timingState==='ready',null,{timeout:12000});
 await d.locator('[data-desktop-action=timing]').click();
 await d.locator('[data-timing-action=reset]').click();await waitTiming();
 await d.locator('[data-timing-select]').selectOption('1');
 const baseTiming=requestTiming.at(-1).segments;
 await d.locator('[data-timing-action=split]').click();await waitTiming();
 assert.equal(requestTiming.at(-1).segments.length,3);
 assert.equal(requestTiming.at(-1).segments[1].end,requestTiming.at(-1).segments[2].start);
 await d.locator('[data-timing-action=merge]').click();await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,baseTiming);
 await d.locator('[data-tuning-action=smart]').click();
 const edgeA=await np(.998,41),edgeB=await np(1.098,41),resizeCount=requestTiming.length;
 await page.mouse.move(edgeA.x,edgeA.y);await page.mouse.down();await page.mouse.move(edgeB.x,edgeB.y,{steps:8});await page.mouse.up();
 assert.equal(await cv.getAttribute('data-smart-gesture'),'timing-commit');await waitTiming();
 const stretchedTiming=requestTiming.at(-1).segments;
 assert.equal(requestTiming.length,resizeCount+1);assert.equal(stretchedTiming[1].length,baseTiming[1].length+1600);
 const startCancel=await np(.75,41),endCancel=await np(.82,41);
 await page.mouse.move(startCancel.x,startCancel.y);await page.mouse.down();await page.mouse.move(endCancel.x,endCancel.y,{steps:5});
 await cv.dispatchEvent('pointercancel');await page.mouse.up();assert.equal(requestTiming.length,resizeCount+1);
 const keepPitchCount=requestTune.length;
 await d.locator('[data-tuning-action=undo]').click();await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,baseTiming);assert.equal(requestTune.length,keepPitchCount);
 await d.locator('[data-tuning-action=redo]').click();await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,stretchedTiming);
 await d.locator('[data-workspace-nav=project]').click();
 const orderedSave=page.waitForEvent('download');await d.locator('[data-save-session]').click();
 const orderedBytes=await readFile(await (await orderedSave).path());
 const packedOrder=await unpackSession(new Blob([orderedBytes]));
 assert.equal(packedOrder.state.single.orderedHistory.past.at(-1),'timing');
 assert.deepEqual(Buffer.from(packedOrder.assets['single-source']),wav);
 // Reopen in a fresh workspace rather than clearing the existing protected
 // archive to make room for a synthetic round-trip test.
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('.jwoo-vocal-launch').click();
 if(!(await d.locator('[data-status]').textContent()).includes('설치 보컬 1종')){
  await d.getByText('고급 · 수동 연결',{exact:true}).click();
  await d.locator('[data-token]').fill('x'.repeat(32));await d.locator('[data-connect]').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 }
 await d.locator('[data-workspace-nav=project]').click();
 if(await d.getAttribute('data-desktop-settings')!=='project')await d.locator('[data-workspace-nav=project]').click();
 await d.locator('[data-load-project]').setInputFiles({name:'ordered.jwoo',mimeType:'application/octet-stream',buffer:orderedBytes});
 await d.locator('[data-project-restore]').click();
 await page.waitForFunction(()=>/^(음원 프로젝트 복원 완료|복원 실패)/.test(document.querySelector('[data-project-status]').textContent),null,{timeout:10000});
 assert.match(await d.locator('[data-project-status]').textContent(),/^음원 프로젝트 복원 완료/);
 await d.locator('[data-workspace-nav=editor]').click();await cv.focus();
 await page.keyboard.press('Control+z');await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,baseTiming);assert.equal(requestTune.length,keepPitchCount);
 await d.locator('[data-desktop-action=timing]').click();
 const protectHead=d.locator('[data-timing-field=protect-head]'),protectTail=d.locator('[data-timing-field=protect-tail]');
 await protectHead.fill('70');await protectTail.fill('95');
 await d.locator('[data-timing-action=protect-set]').click();await waitTiming();
 const protectedSegments=requestTiming.at(-1).segments;
 const anchored=protectedSegments.find(s=>s.protectHead!==undefined);
 assert.ok(anchored);assert.equal(anchored.protectHead,1120);assert.equal(anchored.protectTail,1520);
 await d.locator('[data-timing-action=protect-auto]').click();await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,baseTiming);
 await d.locator('[data-timing-action=undo]').click();await waitTiming();
 assert.deepEqual(requestTiming.at(-1).segments,protectedSegments);
 console.log('PASS_DESKTOP_MANUAL_TIMING_ANCHOR_CONTROLS explicitFrames=true automatic=true undo=true syntheticOutput=true');
 console.log('PASS_DESKTOP_ORDERED_SPLIT_MERGE_RESIZE timingOnly=true cancelNoRequest=true toolbarAndRestoredKeyboard=true sourceExact=true syntheticOutput=true');
 // Small-window geometry retains the existing viewport and keyboard
 // reachable controls, without moving overflow to the entire editor.
 await page.setViewportSize({width:390,height:844});
 const details=d.locator('[data-desktop-action=details]');
 if(await details.getAttribute('aria-expanded')==='false'){await details.focus();await page.keyboard.press('Space');}
 assert.equal(await details.getAttribute('aria-expanded'),'true');await details.focus();
 const small=await d.evaluate(root=>{
  const rect=s=>{const e=root.querySelector(s),r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom};};
  return {editor:rect('[data-workspace-section=editor]'),canvas:rect('[data-analysis-canvas]'),inspector:rect('.vw-studio-inspector'),overview:rect('[data-desktop-overview]'),focus:document.activeElement?.dataset.desktopAction};
 });
 for(const x of [small.editor,small.canvas,small.inspector,small.overview])assert.ok(x.x>=0&&x.x+x.w<=390.5&&x.b<=844.5,JSON.stringify(small));
 assert.ok(small.canvas.h>=140&&small.canvas.b<=small.inspector.y+1);assert.equal(small.focus,'details');
 await shot('06-compact-390.png');
 console.log('PASS_LOGIC_SMALL_WINDOW within390=true keyboardFocus=true editorUsableHeight=true');
 assert.deepEqual(errors,[]);
 console.log('PASS_DESKTOP_SYNTHETIC_WORKSPACE oneCanvas=true autoAnalysis=true fixedViewport=true space=true seek=true fullSong=true exactWav=true selectedNoteAudition=true nativeQuality=false');
}finally{await browser?.close();server.kill('SIGTERM');}
