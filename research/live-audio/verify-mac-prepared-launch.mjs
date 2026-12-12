// Hosted smoke of the real stock Electron app with the real candidate engine.
// Automated startup and graph state do not establish physical output latency.
import assert from 'node:assert/strict';
import {resolve,join,basename} from 'node:path';
import {unpackSession} from '../../src/vocal-session.js';
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createConnection} from 'node:net';
import {_electron as electron} from 'playwright';
import {readPcmWav,encodePcm16} from '../../src/vocal-workflow.js';
const root=resolve(process.argv[2]||'.');
const windows=process.platform==='win32'&&process.arch==='x64',mac=process.platform==='darwin'&&process.arch==='arm64';
if((!windows&&!mac)||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||root!==join(process.env.RUNNER_TEMP,windows?'jwoo-prepared-win':'jwoo-prepared-mac'))throw Error('Hosted prepared candidate only');
console.log('HOSTED_PREPARED_PLATFORM',process.platform,process.arch);
const manifest=JSON.parse(await readFile(join(root,'J-WOO-DEV-MANIFEST.json'),'utf8'));
assert.equal(manifest.revision,process.env.GITHUB_SHA);
assert.equal(manifest.nativeAcceptance,false);
assert.equal(manifest.eligibleForDelivery,false);
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('JWOO_')&&!k.startsWith('OPENUTAU_')&&!['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'].includes(k)));
Object.assign(env,{JWOO_DESKTOP_DEV_PREPARED:'1',JWOO_DESKTOP_DEV_PAYLOAD:join(root,'JwooPayload')});
const exportDir=await mkdtemp(join(process.env.RUNNER_TEMP,'jwoo-export-smoke-'));
async function boundedCall(task,ms,label){let timer;try{return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),ms);})]);}finally{clearTimeout(timer);}}
const app=await electron.launch({executablePath:windows?join(root,'Electron','electron.exe'):join(root,'Electron.app','Contents','MacOS','Electron'),args:[join(root,'App')],env,timeout:120000});
let trialFailure=null;
try{
 const page=await app.firstWindow({timeout:180000});
 await page.waitForURL('http://127.0.0.1:19474/?studio=desktop',{timeout:30000});
 const appState=await app.evaluate(({app})=>({packaged:app.isPackaged,profile:app.getPath('userData')}));
 assert.equal(appState.packaged,false);
 assert.ok(basename(appState.profile)==='J-WOO Studio Prepared Preview Dev');
 const unauthorized=await fetch('http://127.0.0.1:19470/preview/prepare',{method:'POST',headers:{Origin:'http://127.0.0.1:19474'}});
 // The review origin is allowed; the unauthenticated request must stop at the auth gate.
 assert.equal(unauthorized.status,401);
 assert.deepEqual(await unauthorized.json(),{error:'Unauthorized'});
 // Observe the real worklet PCM in this isolated fixture; don't change its
 // normal output path or infer what a physical device would play.
 await page.addInitScript(()=>{
  window.preparedSmokeTaps=[];
  // Copy the actual successful render response inside the renderer before
  // Chromium can evict its DevTools network body. Never re-request the audio.
  const nativeFetch=window.fetch.bind(window);
  window.preparedSmokeSource={count:0,bytes:null,error:null,tunes:[],tuned:[],timings:[],timed:[]};
  window.fetch=async(...args)=>{
   const url=typeof args[0]==='string'?args[0]:args[0]?.url;
   let entry=null;
   const isTiming=url==='http://127.0.0.1:19470/timing';
   if(url==='http://127.0.0.1:19470/tune'||isTiming){
    entry={header:null,error:null,status:null};(isTiming?window.preparedSmokeSource.timings:window.preparedSmokeSource.tunes).push(entry);
    try{
     const raw=await args[1].body.arrayBuffer(),view=new DataView(raw),n=view.getUint32(0,true);
     entry.header=JSON.parse(new TextDecoder().decode(raw.slice(4,4+n)));
     const digest=await crypto.subtle.digest('SHA-256',raw.slice(4+n));
     entry.sourceHash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    }catch(e){entry.error=String(e);}
   }
   const res=await nativeFetch(...args);
   if(entry){
    entry.status=res.status;
    if(res.ok)try{void res.clone().arrayBuffer().then(b=>{(isTiming?window.preparedSmokeSource.timed:window.preparedSmokeSource.tuned).push(new Uint8Array(b));},e=>{entry.error=String(e);});}
    catch(e){entry.error=String(e);}
   }
   if(res.url==='http://127.0.0.1:19470/render'&&res.ok){
    const state=window.preparedSmokeSource;
    state.count++;
    try{const copy=res.clone();void copy.arrayBuffer().then(b=>{state.bytes=new Uint8Array(b);},e=>{state.error=String(e);});}
    catch(e){state.error=String(e);}
   }
   return res;
  };
  const Context=window.AudioContext,Native=window.AudioWorkletNode;
  let captureUrl;
  window.AudioContext=class extends Context{
   constructor(...args){
    super(...args);
    const add=this.audioWorklet.addModule.bind(this.audioWorklet);
    this.audioWorklet.addModule=async(...args)=>{
     captureUrl??=URL.createObjectURL(new Blob([`
      registerProcessor('mac-smoke-capture',class extends AudioWorkletProcessor{
       constructor(){super();this.pcm=new Float32Array(1024);this.right=new Float32Array(1024);this.offset=0;this.quanta=[];}
       process(inputs){const p=inputs[0]?.[0];if(!p)return true;
        if(!this.offset)this.start=currentFrame;
        this.quanta.push({frame:currentFrame,offset:this.offset,length:p.length});
        this.pcm.set(p,this.offset);const right=inputs[0]?.[1];if(right)this.right.set(right,this.offset);this.offset+=p.length;
        if(this.offset===this.pcm.length){this.port.postMessage({start:this.start,pcm:this.pcm,right:inputs[0].length===2?this.right:null,quanta:this.quanta});this.offset=0;this.quanta=[];}
        return true;
       }
      });
     `],{type:'application/javascript'}));
     await Promise.all([add(...args),add(captureUrl)]);
    };
   }
  };
  window.AudioWorkletNode=class extends Native{
   constructor(context,name,options){
    super(context,name,options);if(name!=='jwoo-world-research')return;
    const state={edits:[],frames:[],rate:context.sampleRate,prepares:0,first:null,clocks:[],startup:null,rendererGaps:[],loops:[],timingRevisions:[],handoffs:[],done:null,slotEdits:[],slots:[]};
    this.port.addEventListener('message',e=>{if(e.data?.type==='first'&&!state.first)state.first=e.data;if(e.data?.type==='clock')state.clocks.push(e.data);if(e.data?.type==='startup-stable')state.startup=e.data;if(e.data?.type==='render-gap')state.rendererGaps.push(e.data);if(e.data?.type==='loop')state.loops.push(e.data);if(e.data?.type==='timing-revision')state.timingRevisions.push(e.data);if(e.data?.type==='handoff')state.handoffs.push(e.data);if(e.data?.type==='done')state.done=e.data;});
    const send=this.port.postMessage.bind(this.port);
    this.port.postMessage=(m,transfer)=>{
     if(m.type==='prepare'){state.prepares++;if(m.slot!==undefined)state.slots.push({slot:m.slot,begin:m.begin,end:m.end,bytes:m.prepared.byteLength});}
     if(m.type==='edit'&&m.slot!==undefined)state.slotEdits.push({slot:m.slot,revision:m.revision,gainMin:Math.min(...m.gains),patches:m.timingPatches.length});
     if(m.type==='edit')state.edits.push({at:context.currentTime,revision:m.revision,peak:Math.max(...m.cents.map(Math.abs)),wetPeak:Math.max(...m.wet),wetFirst:m.wet.findIndex(v=>v>0),wetLast:m.wet.findLastIndex(v=>v>0),formantPeak:Math.max(...(m.formants??[0]).map(Math.abs)),gainMin:Math.min(...(m.gains??[0])),patches:m.timingPatches?.map(p=>({start:p.start,end:p.end,at:p.at,length:p.clip?.length??0}))??[]});
     return send(m,transfer);
    };
    const channels=options.outputChannelCount[0];const tap=new Native(context,'mac-smoke-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:channels,channelCountMode:'explicit'});
    // Capture processor leaves its own output silent.
    tap.port.onmessage=({data:f})=>state.frames.push({start:f.start,at:f.start/context.sampleRate,pcm:f.pcm,right:f.right,quanta:f.quanta});
    this.connect(tap);tap.connect(context.destination);
    window.preparedSmokeTaps.push(state);
   }
  };
 });
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles(join(root,'J-WOO-Prepared-Test-Signal.musicxml'));
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const dialog=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await dialog.locator('[data-render]').click();
 await page.waitForFunction(()=>window.preparedSmokeSource.bytes!==null||window.preparedSmokeSource.error!==null,{},{timeout:40000});
 const capturedSource=await page.evaluate(()=>({count:window.preparedSmokeSource.count,error:window.preparedSmokeSource.error,bytes:Array.from(window.preparedSmokeSource.bytes??[])}));
 assert.equal(capturedSource.count,1,'Expected exactly one actual render response');
 assert.equal(capturedSource.error,null,'Actual render response capture failed');
 const source=readPcmWav(Uint8Array.from(capturedSource.bytes));
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:40000});
 await page.waitForFunction(()=>document.querySelector('[data-desktop-presentation="logic-ivory"]')?.dataset.desktopDetails==='open');
 const appearance=await dialog.evaluate(root=>{
  const plot=root.querySelector('.vw-studio-plot'), inspector=root.querySelector('.vw-studio-inspector'), overview=root.querySelector('.desktop-track-overview'), canvas=root.querySelector('[data-analysis-canvas]');
  return {right:inspector.getBoundingClientRect().left>=plot.getBoundingClientRect().right-1,trackAbove:overview.getBoundingClientRect().bottom<canvas.getBoundingClientRect().top,charcoal:getComputedStyle(inspector).backgroundColor,ivory:[...canvas.getContext('2d').getImageData(1,1,1,1).data]};
 });
 assert.deepEqual(appearance,{right:true,trackAbove:true,charcoal:'rgb(34, 36, 38)',ivory:[236,232,219,255]});
 console.log('DESKTOP_LOGIC_VISUAL_LAYOUT_PASS',JSON.stringify(appearance));
 await dialog.locator('[data-tuning-action=smart]').click();
 // Assert the actual staged dependency uses the executable module MIME.
 const moduleAsset=await page.evaluate(async()=>{
  const r=await fetch('/assets/jwoo-prepared-preview/timing-patch-mixer.js');
  return {status:r.status,type:r.headers.get('content-type')};
 });
 assert.equal(moduleAsset.status,200);assert.match(moduleAsset.type,/javascript/);
 await dialog.locator('[data-studio-action=play-live]').click();
 try{await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:12000});}
 catch(e){console.error('MAC_PREPARED_START_DIAGNOSTICS',JSON.stringify(await page.evaluate(()=>{const p=document.querySelector('[data-tuning-panel]');return {state:p?.dataset.livePreview,failure:p?.dataset.livePreviewFailure,visibleText:p?.innerText?.slice(0,1500),graphs:window.preparedSmokeTaps.length};})));throw e;}
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>.2,{},{timeout:6000});
 const canvas=dialog.locator('[data-analysis-canvas]');
 const box=await canvas.boundingBox();
 assert.ok(box,'The integrated editor must be visible');
 const bottom=await canvas.evaluate(c=>Number(c.dataset.pitchBottom));
 const x=box.x+box.width*.27,mid=box.y+(22+bottom)/2;
 for(const offset of [0,10,-10,20,-20,30,-30]){
  await page.mouse.move(x,mid+offset);await page.mouse.down();
  if(await canvas.getAttribute('data-smart-gesture')==='captured')break;
  await page.mouse.up();
 }
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'captured');
 const initial=await page.evaluate(()=>window.preparedSmokeTaps[0]?.frames.length??0);
 assert.ok(initial>=4,'The prepared worklet must output PCM before editing');
 await page.mouse.move(x,mid-68);
 await page.waitForFunction(()=>{const t=window.preparedSmokeTaps[0];const e=t?.edits.find(v=>v.peak>=100);return e&&t.frames.at(-1)?.at>e.at+.26;},{},{timeout:5000});
 async function pitchFor(which){
  return page.evaluate(which=>{
   const t=window.preparedSmokeTaps[0];
   const at=(which==='undo'?t.edits.at(-1):t.edits.find(v=>v.peak>=100)).at;
   function hz(a,b){
    const pcm=t.frames.filter(f=>f.at>=a&&f.at<b).flatMap(f=>Array.from(f.pcm)),cross=[];
    for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)cross.push(i);
    if(cross.length<3)return null;
    const periods=cross.slice(1).map((v,i)=>v-cross[i]).sort((a,b)=>a-b);
    return t.rate/periods[periods.length>>1];
   }
   return {original:hz(at-.15,at-.05),edited:hz(at+.12,at+.23),revisions:t.edits.length};
  },which);
 }
 const observation=await pitchFor('drag');
 assert.ok(observation.original&&observation.edited>observation.original*1.07,JSON.stringify(observation));
 await page.mouse.up();
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit');
 await page.waitForFunction(()=>window.preparedSmokeTaps[0]?.edits.length>0&&document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing');
 await page.waitForTimeout(120);
 const graph=await page.evaluate(()=>window.preparedSmokeTaps.map(t=>({prepares:t.prepares,revisions:t.edits.length})));
 assert.deepEqual(graph,[{prepares:1,revisions:observation.revisions}]);
 console.log('MAC_PREPARED_STUDIO_REAL_NATIVE_STARTUP_PASS',manifest.revision,'preparedGraph=true physical=false logic=false');
 console.log('MAC_PREPARED_STUDIO_DRAG_PCM_PASS',JSON.stringify({...observation,physical:false}));
 await dialog.locator('[data-tuning-action=undo]').click();
 await page.waitForFunction(count=>{
  const t=window.preparedSmokeTaps[0],e=t?.edits.at(-1);
  return t?.edits.length===count+1&&e.peak===0&&t.frames.at(-1)?.at>e.at+.26;
 },observation.revisions,{timeout:5000});
 const restored=await pitchFor('undo');
 // Preserve the original acceptance window and tolerance. In addition, inspect
 // dry PCM before the gesture, the actual neutral wet mask, and each quantum's
 // timestamp. A missing tap quantum must not silently compress the sample axis.
 const trace=await page.evaluate(()=>{
  const t=window.preparedSmokeTaps[0],undo=t.edits.at(-1),drag=t.edits.find(v=>v.peak>=100);
  const select=(a,b)=>t.frames.filter(f=>f.at>=a&&f.at<b).map(f=>({
   start:f.start,quanta:f.quanta,pcm:Array.from(f.pcm)
  }));
  return {first:t.first,rate:t.rate,drag,undo,clocks:t.clocks.slice(),startup:t.startup,rendererGaps:t.rendererGaps.slice(),allQuanta:t.frames.flatMap(f=>f.quanta.map(q=>q.frame)),before:select(drag.at-.15,drag.at-.05),after:select(undo.at+.12,undo.at+.23)};
 });
 assert.equal(source.rate,48000);
 assert.equal(trace.rate,48000);
 assert.ok(trace.first&&Number.isInteger(trace.first.frame)&&Number.isInteger(trace.first.samples));
 assert.ok(restored.edited&&trace.after.length>=4,'Undo must return sustained PCM, not silence');
 function compare(frames){
  let maxError=0,compared=0,firstMismatch=null,gaps=0,previousEnd=null;
  for(const f of frames){
   assert.ok(f.quanta.length&&f.quanta[0].frame===f.start);
   let covered=0;
   for(const q of f.quanta){
    assert.equal(q.offset,covered);assert.equal(q.length,128);
    if(previousEnd!==null&&q.frame!==previousEnd)gaps++;
    previousEnd=q.frame+q.length;covered+=q.length;
    const sample=q.frame-trace.first.frame+trace.first.samples;
    assert.ok(sample>=0&&sample+q.length<=source.frames);
    for(let i=0;i<q.length;i++){
     const actual=f.pcm[q.offset+i],expected=source.sample(sample+i),error=Math.abs(actual-expected);
     assert.ok(Number.isFinite(error));
     if(error>2**-22&&firstMismatch===null)firstMismatch={sample:sample+i,actual,expected};
     maxError=Math.max(maxError,error);compared++;
    }
   }
   assert.equal(covered,f.pcm.length);
  }
  return {maxError,compared,gaps,firstMismatch};
 }
 const before=compare(trace.before),after=compare(trace.after);
 // Independent renderer-cursor checkpoints, rather than assuming that the
 // hosted AudioContext's first timestamp remains a continuous sample clock.
 // Keep the original whole-window alignment assertions below unchanged.
 const clockByFrame=new Map(trace.clocks.map(c=>[c.frame,c]));
 function compareClockSamples(frames){
  let maxError=0,compared=0,checkpoints=0,offsets=new Set();
  for(const f of frames)for(const q of f.quanta){
   const c=clockByFrame.get(q.frame);
   if(!c||c.tag!==trace.first.tag)continue;
   assert.equal(c.blockSamples,q.length);
   const sample=c.samples-c.blockSamples;
   assert.ok(sample>=0&&sample+q.length<=source.frames);
   offsets.add(sample-(q.frame-trace.first.frame+trace.first.samples));
   for(let i=0;i<q.length;i++){
    const err=Math.abs(f.pcm[q.offset+i]-source.sample(sample+i));
    assert.ok(Number.isFinite(err));maxError=Math.max(maxError,err);compared++;
   }
   checkpoints++;
  }
  return {maxError,compared,checkpoints,offsets:[...offsets]};
 }
 const relevantQuanta=trace.allQuanta.filter(f=>f>=trace.first.frame&&f<=trace.after.at(-1).quanta.at(-1).frame);
 const captureGaps=[];
 for(let i=1;i<relevantQuanta.length;i++)if(relevantQuanta[i]!==relevantQuanta[i-1]+128)captureGaps.push({prev:relevantQuanta[i-1],next:relevantQuanta[i]});
 const cursorBefore=compareClockSamples(trace.before),cursorAfter=compareClockSamples(trace.after);
 const clockOffsets=trace.clocks.filter(c=>c.tag===trace.first.tag).map(c=>({frame:c.frame,offset:c.samples-c.blockSamples-(c.frame-trace.first.frame+trace.first.samples)}));
 console.log('MAC_PREPARED_STUDIO_CURSOR_TRACE',JSON.stringify({cursorBefore,cursorAfter,captureGaps,clockOffsets,startup:trace.startup,rendererGaps:trace.rendererGaps,physical:false}));
 console.log('MAC_PREPARED_STUDIO_UNDO_DIAGNOSTICS',JSON.stringify({first:trace.first,drag:trace.drag,undo:trace.undo,before,after,physical:false}));
 assert.ok(trace.before.length>=4&&before.gaps===0&&before.maxError<=2**-22,'Pre-edit dry alignment failed: '+JSON.stringify(before));
 assert.equal(trace.undo.wetPeak,0,'Undo must clear all wet controls');
 assert.ok(cursorBefore.checkpoints>=4&&cursorAfter.checkpoints>=4,'Insufficient independent renderer cursor checkpoints');
 assert.ok(cursorBefore.maxError<=2**-22&&cursorAfter.maxError<=2**-22,'Renderer-cursor-aligned dry PCM mismatch');
 assert.ok(trace.startup&&trace.startup.stableQuanta===8&&trace.startup.frame===trace.first.frame,'Startup must announce the real first sample only after stable callbacks');
 assert.equal(trace.rendererGaps.length,0,'Renderer reported a clock gap after start');
 assert.equal(captureGaps.length,0,'Capture discontinuity across gesture and undo');
 assert.equal(after.gaps,0,'Captured PCM is discontinuous');
 const {maxError,compared}=after;
 assert.ok(maxError<=2**-22,JSON.stringify({restored:restored.edited,compared,maxError}));
 assert.deepEqual(await page.evaluate(()=>window.preparedSmokeTaps.map(t=>t.prepares)),[1]);
 console.log('MAC_PREPARED_STUDIO_UNDO_PCM_PASS',JSON.stringify({restored:restored.edited,compared,maxError,physical:false}));
 // Stage 3: exercise real history, the real offline engine and the actual
 // Electron download path. Stub only the native destination choice so the
 // fixture cannot write outside its private runner directory.
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),0,'No offline render on release or Undo');
 const redoButton=dialog.locator('[data-tuning-action=redo]'),undoButton=dialog.locator('[data-tuning-action=undo]');
 async function travel(button,peak){
  const count=await page.evaluate(()=>window.preparedSmokeTaps[0].edits.length);
  assert.ok(await button.isEnabled(),'History control must remain usable while playing');
  await button.click();
  await page.waitForFunction(({count,peak})=>{const t=window.preparedSmokeTaps[0];return t.edits.length===count+1&&t.edits.at(-1).peak===peak&&document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing';},{count,peak},{timeout:3000});
 }
 await travel(redoButton,trace.drag.peak);
 await travel(undoButton,0);
 await travel(redoButton,trace.drag.peak);
 const lastEdit=await page.evaluate(()=>window.preparedSmokeTaps[0].edits.at(-1));
 await page.waitForFunction(at=>window.preparedSmokeTaps[0].frames.at(-1)?.at>at+.10,lastEdit.at,{timeout:3000});
 const tail=await page.evaluate(()=>{
  const t=window.preparedSmokeTaps[0];return {graphs:window.preparedSmokeTaps.length,prepares:t.prepares,edits:t.edits.map(e=>e.peak),frames:t.frames.flatMap(f=>f.quanta.map(q=>q.frame)).filter(f=>f>=t.first.frame),tunes:window.preparedSmokeSource.tunes.length};
 });
 assert.equal(tail.graphs,1);assert.equal(tail.prepares,1);assert.equal(tail.tunes,0);
 assert.deepEqual(tail.edits.slice(-4),[0,trace.drag.peak,0,trace.drag.peak]);
 for(let i=1;i<tail.frames.length;i++)assert.equal(tail.frames[i]-tail.frames[i-1],128,'History must not interrupt captured playback');
 console.log('MAC_PREPARED_STUDIO_HISTORY_NO_RENDER_PASS',JSON.stringify({revisions:tail.edits.length,graphCount:tail.graphs,offlineRequests:tail.tunes,physical:false}));
 await dialog.locator('[data-studio-action=stop]').click();
 const editedPath=join(exportDir,'edited.wav'),neutralPath=join(exportDir,'neutral.wav');
 await app.evaluate(({dialog,BrowserWindow},paths)=>{
  const wc=BrowserWindow.getAllWindows()[0].webContents,session=wc.session;
  globalThis.jwooSmokeDownloads={paths:[...paths],selected:[],done:[]};
  dialog.showSaveDialogSync=()=>{
   const s=globalThis.jwooSmokeDownloads,next=s.paths.shift();
   if(!next)throw Error('Unexpected additional save dialog');
   s.selected.push(next);return next;
  };
  session.on('will-download',(_event,item,contents)=>{
   if(contents.id===wc.id)item.once('done',(_e,state)=>globalThis.jwooSmokeDownloads.done.push({state,path:item.getSavePath()}));
  });
 },[editedPath,neutralPath]);
 const exportNav=dialog.locator('[data-workspace-nav=export]');await exportNav.click();
 const save=dialog.locator('[data-download]');
 async function saveFile(expectedPath,count){
  assert.ok(await save.isEnabled(),'Latest committed revision must be exportable');
  await save.click({timeout:8000});
  console.log('MAC_PREPARED_SAVE_CLICKED',JSON.stringify({count}));
  const deadline=Date.now()+40000;
  let state;
  do{
   state=await boundedCall(app.evaluate(()=>globalThis.jwooSmokeDownloads),5000,'Download status IPC timed out');
   if(state.done.length>=count)break;
   await new Promise(r=>setTimeout(r,100));
  }while(Date.now()<deadline);
  assert.equal(state.done.length,count,JSON.stringify(state));
  console.log('MAC_PREPARED_SAVE_FILE_DONE',JSON.stringify({count,state:state.done.at(-1).state}));
  assert.deepEqual(state.done.at(-1),{state:'completed',path:expectedPath});
  await page.waitForFunction(()=>!document.querySelector('[data-download]')?.disabled,{},{timeout:10000});
  return new Uint8Array(await readFile(expectedPath));
 }
 const editedBytes=await saveFile(editedPath,1);
 await page.waitForFunction(()=>window.preparedSmokeSource.tuned.length===1,{},{timeout:10000});
 const evidence=await page.evaluate(()=>({requests:window.preparedSmokeSource.tunes,bytes:Array.from(window.preparedSmokeSource.tuned[0])}));
 assert.equal(evidence.requests.length,1);
 const req=evidence.requests[0];assert.equal(req.status,200);assert.equal(req.error,null);
 const hash=createHash('sha256').update(Uint8Array.from(capturedSource.bytes)).digest('hex');
 assert.equal(req.sourceHash,hash);assert.equal(req.header.sourceSha256,hash);
 assert.equal(req.header.edits.length,1);assert.equal(req.header.edits[0].index,0);
 assert.equal(req.header.edits[0].edit.center,trace.drag.peak);
 assert.deepEqual(editedBytes,Uint8Array.from(evidence.bytes),'Actual disk WAV must equal native engine response');
 const edited=readPcmWav(editedBytes);
 assert.equal(edited.rate,source.rate);assert.equal(edited.frames,source.frames);assert.equal(edited.channels,1);assert.equal(edited.bits,16);
 function frequency(w,a,b){
  const crosses=[];
  for(let i=Math.ceil(a*w.rate);i<Math.floor(b*w.rate);i++){
   const u=w.sample(i-1),v=w.sample(i);
   if(u<=0&&v>0)crosses.push(i-1-u/(v-u));
  }
  assert.ok(crosses.length>10,'Insufficient voiced cycles for independent WAV pitch measurement');
  return w.rate*(crosses.length-1)/(crosses.at(-1)-crosses[0]);
 }
 const sourceHz=frequency(source,.6,1.6),editedHz=frequency(edited,.6,1.6);
 const measuredCents=1200*Math.log2(editedHz/sourceHz);
 assert.ok(Math.abs(measuredCents-trace.drag.peak)<=50,JSON.stringify({sourceHz,editedHz,measuredCents,target:trace.drag.peak}));
 let unaffected=0;
 for(let i=source.rate*3;i<source.rate*4;i++){assert.equal(edited.sample(i),source.sample(i),'Unedited second note changed');unaffected++;}
 console.log('MAC_PREPARED_STUDIO_EDITED_WAV_DISK_PASS',JSON.stringify({requestedCents:trace.drag.peak,measuredCents,sourceHz,editedHz,bytes:editedBytes.length,unchangedSamples:unaffected,sha256:createHash('sha256').update(editedBytes).digest('hex'),physical:false}));
 // Undo to the original and export again without a redundant tune request.
 // The history controls remain in the editor, independent of export.
 const editorNav=dialog.locator('[data-workspace-nav=editor]');
 if(await editorNav.count())await editorNav.click();
 await undoButton.click();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.tuningEdits==='0');
 await exportNav.click();
 const neutralBytes=await saveFile(neutralPath,2);
 assert.deepEqual(neutralBytes,Uint8Array.from(capturedSource.bytes),'Neutral saved WAV must equal immutable source');
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),1,'Neutral export must not re-render');
 console.log('MAC_PREPARED_STUDIO_NEUTRAL_WAV_DISK_PASS',JSON.stringify({bytes:neutralBytes.length,sha256:hash,offlineRequests:1,physical:false}));
 // Return to a dirty pitch revision. All audition modes must use a live
 // graph, not the previously cached WAV or a second offline /tune call.
 await editorNav.click();
 await dialog.locator('[data-studio-action=play-original]').click();
 await page.waitForFunction(()=>!!document.querySelector('[data-timing-playing="original"]'));
 await redoButton.click();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.tuningState==='dirty');
 async function newGraph(click){
  const count=await page.evaluate(()=>window.preparedSmokeTaps.length);
  await click();
  await page.waitForFunction(count=>window.preparedSmokeTaps.length===count+1&&document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',count,{timeout:12000});
  return count;
 }
 async function noRender(){
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),1,'Only the earlier explicit WAV export may render');
  assert.equal(await page.evaluate(()=>document.querySelector('[data-tuning-panel]')?.dataset.tuningState),'dirty');
 }
 const preparedPlayback=async trigger=>{
  const i=await newGraph(trigger);
  await page.waitForFunction(i=>{
   const t=window.preparedSmokeTaps[i];
   return t.first&&t.edits.at(-1)?.peak===300&&t.frames.at(-1)?.start>t.first.frame+4800;
  },i,{timeout:5000});
  assert.equal(await page.evaluate(()=>!!document.querySelector('[data-timing-playing="original"]')),false,'Original must stop when current edited playback starts');
  await noRender();
 };
 await preparedPlayback(async()=>{
  await dialog.locator('[data-analysis-canvas]').focus();
  await page.keyboard.press('Space');
 });
 // Stop and immediately start through the visible transport; a closing
 // context must not discard the second request or fall back to dry PCM.
 await preparedPlayback(()=>page.evaluate(()=>{
  document.querySelector('[data-studio-action="stop"]').click();
  document.querySelector('[data-studio-action="play-latest"]').click();
 }));
 await dialog.locator('[data-studio-action=stop]').click();
 await page.waitForFunction(()=>!document.querySelector('[data-tuning-panel]')?.dataset.livePreview);
 console.log('DESKTOP_VISIBLE_EDITED_AND_SPACE_NO_RENDER_PASS');
 const audition=await newGraph(()=>dialog.locator('[data-studio-action=audition-note]').click());
 await page.waitForFunction(i=>window.preparedSmokeTaps[i].frames.length>=10,audition,{timeout:5000});
 await noRender();
 await page.waitForFunction(()=>!document.querySelector('[data-tuning-panel]')?.dataset.livePreview,{},{timeout:5000});
 console.log('MAC_PREPARED_STUDIO_NOTE_AUDITION_NO_RENDER_PASS');
 await dialog.locator('[data-studio-action=loop-note]').click();
 const repeat=await newGraph(()=>dialog.locator('[data-studio-action=play-latest]').click());
 await page.waitForFunction(i=>window.preparedSmokeTaps[i].loops.length>=1,repeat,{timeout:6000});
 await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i];return t.frames.at(-1)?.start>t.loops[0].frame+1024;},repeat,{timeout:3000});
 const repeatState=await page.evaluate(i=>{const t=window.preparedSmokeTaps[i];const a=t.frames.flatMap(f=>f.quanta.map(q=>q.frame)).filter(f=>f>=t.first.frame);return {loops:t.loops.length,prepares:t.prepares,gaps:a.slice(1).filter((f,j)=>f!==a[j]+128).length,rendererGaps:t.rendererGaps.length};},repeat);
 assert.equal(repeatState.prepares,1);assert.equal(repeatState.gaps,0);assert.equal(repeatState.rendererGaps,0);await noRender();
 await dialog.locator('[data-studio-action=stop]').click();
 await dialog.locator('[data-studio-action=loop-toggle]').click();
 console.log('MAC_PREPARED_STUDIO_LOOP_NO_RENDER_PASS',JSON.stringify(repeatState));
 // The file is only a synthetic backing input. The stereo output is
 // measured inside the existing render graph, not a mixed download.
 const backingPath=join(exportDir,'backing-input.wav');
 await writeFile(backingPath,encodePcm16({rate:48000,channels:2,frames:source.frames,sample:(_i,ch)=>ch===0?.125:-.125}));
 await dialog.locator('[data-workspace-nav=mix]').click();
 await dialog.locator('[data-backing]').setInputFiles(backingPath);
 await page.waitForFunction(()=>document.querySelector('[data-backing-info]')?.textContent.includes('backing-input.wav'));
 await dialog.locator('[data-backing-confirm]').check();
 await exportNav.click();
 const mix=await newGraph(()=>dialog.locator('[data-mix-preview]').click());
 await page.waitForFunction(i=>window.preparedSmokeTaps[i].frames.some(f=>f.right&&f.start>window.preparedSmokeTaps[i].first.frame+1024),mix,{timeout:5000});
 const stereo=await page.evaluate(i=>{
  const t=window.preparedSmokeTaps[i],f=t.frames.find(f=>f.right&&f.start>t.first.frame+1024);
  return {samples:f.pcm.length,maxError:f.pcm.reduce((e,x,j)=>Math.max(e,Math.abs(x-f.right[j]-.1625)),0),prepares:t.prepares};
 },mix);
 assert.equal(stereo.prepares,1);assert.ok(stereo.maxError<1e-6,JSON.stringify(stereo));await noRender();
 await editorNav.click();await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_PREPARED_STUDIO_STEREO_MIX_NO_RENDER_PASS',JSON.stringify(stereo));
 // Also cover the top-level vocal-only preview on the same dirty revision.
 await exportNav.click();
 await newGraph(()=>dialog.locator('[data-vocal-preview]').click());await noRender();
 await editorNav.click();await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_PREPARED_STUDIO_VOCAL_PREVIEW_NO_RENDER_PASS');
 // Real prepared controls: change gain and formant while the graph is open.
 await dialog.locator('[data-desktop-action=pitch]').click();
 const gain=dialog.locator('[data-tuning-field=gain]'),formant=dialog.locator('[data-tuning-field=formant]');
 async function changeField(field,value){
  assert.ok(await field.isEnabled());
  await field.evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},value);
 }
 // Start at zero on the edited note, then change gain and formant.
 await dialog.locator('[data-studio-seek]').evaluate(el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}));});
 const controls=await newGraph(()=>dialog.locator('[data-studio-action=play-live]').click());
 await changeField(gain,-6);await changeField(formant,2);
 await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i],last=t.edits.at(-1);return last?.gainMin===-6&&last.formantPeak===2&&t.frames.at(-1)?.at>last.at+.15;},controls,{timeout:5000});
 await noRender();
 assert.equal(await page.evaluate(i=>window.preparedSmokeTaps[i].prepares,controls),1);
 await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_PREPARED_STUDIO_FORMANT_GAIN_NO_RENDER_PASS');
 // Confirm timing history commits are draft-only, then export the combined
 // pitch/formant/gain + time revision through the actual native save path.
 await dialog.locator('[data-desktop-action=timing]').click();
 const length=dialog.locator('[data-timing-field=length]');
 const originalLength=Number(await length.inputValue());
 assert.ok(originalLength>.4);
 await changeField(length,originalLength-.2);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),1);
 await undoButton.click();await redoButton.click();
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),1);
 console.log('MAC_PREPARED_STUDIO_TIMING_HISTORY_NO_RENDER_PASS');
 // The shortened note must be audible at its new duration and the old tail
 // erased, on the actual prepared graph. No /tune or /timing request.
 const oldTimingPreview=await newGraph(()=>dialog.locator('[data-timing-action=apply]').click());
 await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i];return t.timingRevisions.length>0&&t.frames.at(-1)?.start>t.first.frame+48000*2.5;},oldTimingPreview,{timeout:12000});
 const timedTrace=await page.evaluate(i=>{
  const t=window.preparedSmokeTaps[i],p=t.edits.at(-1).patches[0];
  let silent=0,peak=0,voice=0,energy=0;
  for(const f of t.frames)for(const q of f.quanta){
   const at=q.frame-t.first.frame+t.first.samples;
   for(let j=0;j<q.length;j++){
    const k=at+j,v=f.pcm[q.offset+j];
    if(k>=p.at+p.length+960&&k<p.end-960){silent++;peak=Math.max(peak,Math.abs(v));}
    if(k>=p.at+24000&&k<p.at+48000){voice++;energy+=v*v;}
   }
  }
  return {p,silent,peak,voice,rms:Math.sqrt(energy/Math.max(1,voice)),prepares:t.prepares,gaps:t.rendererGaps.length};
 },oldTimingPreview);
 assert.equal(timedTrace.prepares,1);assert.equal(timedTrace.gaps,0);assert.ok(timedTrace.silent>2000&&timedTrace.peak<1e-6&&timedTrace.voice>10000&&timedTrace.rms>.001,JSON.stringify(timedTrace));
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);await noRender();
 await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_PREPARED_STUDIO_TIMING_AUDITION_PCM_NO_RENDER_PASS',JSON.stringify(timedTrace));
 // Repeat a changed destination note on the same graph; no export requests.
 await dialog.locator('[data-studio-action=loop-note]').click();
 const timedRepeat=await newGraph(()=>dialog.locator('[data-studio-action=play-latest]').click());
 await page.waitForFunction(i=>window.preparedSmokeTaps[i].loops.length>0,timedRepeat,{timeout:8000});
 const timingLoop=await page.evaluate(i=>{const t=window.preparedSmokeTaps[i];return {loops:t.loops.length,patches:t.timingRevisions.at(-1).patches,prepares:t.prepares,gaps:t.rendererGaps.length};},timedRepeat);
 assert.ok(timingLoop.patches>0);assert.equal(timingLoop.prepares,1);assert.equal(timingLoop.gaps,0);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);await noRender();
 await dialog.locator('[data-studio-action=stop]').click();await dialog.locator('[data-studio-action=loop-toggle]').click();
 console.log('MAC_PREPARED_STUDIO_TIMING_LOOP_NO_RENDER_PASS',JSON.stringify(timingLoop));
 // Actual stereo mix output with a timing patch and preserved backing phase.
 await exportNav.click();
 const timedMix=await newGraph(()=>dialog.locator('[data-mix-preview]').click());
 await page.waitForFunction(i=>window.preparedSmokeTaps[i].frames.some(f=>f.right&&f.start>window.preparedSmokeTaps[i].first.frame+1024),timedMix,{timeout:8000});
 const mixEvidence=await page.evaluate(i=>{const t=window.preparedSmokeTaps[i],f=t.frames.find(f=>f.right&&f.start>t.first.frame+1024);return {patches:t.timingRevisions.at(-1).patches,maxError:f.pcm.reduce((e,x,j)=>Math.max(e,Math.abs(x-f.right[j]-.1625)),0),prepares:t.prepares};},timedMix);
 assert.ok(mixEvidence.patches>0&&mixEvidence.maxError<1e-6);assert.equal(mixEvidence.prepares,1);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);await noRender();
 await editorNav.click();await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_PREPARED_STUDIO_TIMING_STEREO_MIX_NO_RENDER_PASS',JSON.stringify(mixEvidence));
 const combinedPath=join(exportDir,'combined.wav');
 console.log('MAC_PREPARED_COMBINED_EXPORT_BEGIN');
 const queued=await boundedCall(app.evaluate((_electron,p)=>{
  if(typeof p!=='string'||!p.endsWith('combined.wav'))throw Error('Invalid test destination');
  const s=globalThis.jwooSmokeDownloads;
  s.paths.push(p);return s.paths.slice();
 },combinedPath),8000,'Combined download destination setup timed out');
 assert.deepEqual(queued,[combinedPath]);
 console.log('MAC_PREPARED_COMBINED_DESTINATION_READY');
 await exportNav.click({timeout:8000});
 console.log('MAC_PREPARED_COMBINED_EXPORT_PANEL_READY',JSON.stringify(await page.evaluate(()=>({pitch:document.querySelector('[data-tuning-panel]')?.dataset.tuningState,timing:document.querySelector('[data-timing-panel]')?.dataset.timingState,saveDisabled:document.querySelector('[data-download]')?.disabled}))));
 let combined;
 try{combined=await saveFile(combinedPath,3);}
 catch(e){
  try{console.error('MAC_PREPARED_COMBINED_EXPORT_DIAGNOSTICS',JSON.stringify(await boundedCall(page.evaluate(()=>({pitch:document.querySelector('[data-tuning-panel]')?.dataset.tuningState,timing:document.querySelector('[data-timing-panel]')?.dataset.timingState,timingStatus:document.querySelector('[data-timing-status]')?.textContent,pitchStatus:document.querySelector('[data-tuning-status]')?.textContent,requests:[...window.preparedSmokeSource.tunes,...window.preparedSmokeSource.timings].map(({status,error})=>({status,error})),message:document.querySelector('[data-status]')?.textContent})),4000,'Renderer diagnostics timed out')));}catch(d){console.error('MAC_PREPARED_COMBINED_DIAGNOSTICS_FAILED',d.message);}
  throw e;
 }
 await page.waitForFunction(()=>window.preparedSmokeSource.timed.length===1,{},{timeout:10000});
 const chain=await page.evaluate(()=>({pitch:window.preparedSmokeSource.tunes.at(-1),pitchCount:window.preparedSmokeSource.tunes.length,timing:window.preparedSmokeSource.timings[0],timingCount:window.preparedSmokeSource.timings.length,base:Array.from(window.preparedSmokeSource.tuned.at(-1)),bytes:Array.from(window.preparedSmokeSource.timed[0])}));
 assert.equal(chain.pitchCount,2);assert.equal(chain.timingCount,1);
 assert.equal(chain.pitch.status,200);assert.equal(chain.timing.status,200);assert.equal(chain.pitch.error,null);assert.equal(chain.timing.error,null);
 assert.equal(chain.pitch.header.edits[0].edit.formant,2);assert.equal(chain.pitch.header.edits[0].edit.gain,-6);
 const baseHash=createHash('sha256').update(Uint8Array.from(chain.base)).digest('hex');
 assert.equal(chain.timing.sourceHash,baseHash);assert.equal(chain.timing.header.sourceSha256,baseHash);
 assert.ok(chain.timing.header.segments.some(s=>Math.abs(s.length-(originalLength-.2)*source.rate)<=1));
 assert.deepEqual(combined,Uint8Array.from(chain.bytes));assert.equal(readPcmWav(combined).frames,source.frames);
 console.log('MAC_PREPARED_STUDIO_COMBINED_TIMING_WAV_DISK_PASS',JSON.stringify({pitchRequests:chain.pitchCount,timingRequests:chain.timingCount,bytes:combined.length,physical:false}));
 // Stage 4: existing synthetic signal is explicitly NOT Korean singing.
 // Test the real controls and exact protected PCM on the packaged app.
 await editorNav.click();
 await dialog.locator('[data-desktop-action=pitch]').click();
 await changeField(gain,0);
 const rangePanel=dialog.locator('[data-tuning-range]');
 if(!await rangePanel.evaluate(el=>el.open))await rangePanel.locator('summary').click();
 await dialog.locator('[data-tuning-range-suggest]').click();
 assert.equal(await dialog.locator('[data-tuning-range-evidence]').getAttribute('data-state'),'review');
 const from=Number(await dialog.locator('[data-tuning-range-edge=from]').inputValue()),to=Number(await dialog.locator('[data-tuning-range-edge=to]').inputValue());
 assert.ok(from>0&&to<100&&to-from>50);
 await dialog.locator('[data-tuning-range-apply]').click();
 await dialog.locator('[data-desktop-action=timing]').click();
 await dialog.locator('[data-timing-action=protect-suggest]').click();
 assert.equal(await dialog.locator('[data-timing-protect-evidence]').getAttribute('data-state'),'review');
 const head=Math.round(Number(await dialog.locator('[data-timing-field=protect-head]').inputValue())*48),tailGuard=Math.round(Number(await dialog.locator('[data-timing-field=protect-tail]').inputValue())*48);
 assert.ok(head>=1440&&tailGuard>=1440);
 await dialog.locator('[data-timing-action=protect-set]').click();
 await exportNav.click();
 const protectedGraph=await newGraph(()=>dialog.locator('[data-vocal-preview]').click());
 await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i];return t.timingRevisions.length&&t.frames.at(-1)?.start>t.first.frame+48000*2.5;},protectedGraph,{timeout:12000});
 const protectedPCM=await page.evaluate(({i,head,tailGuard})=>{
  const t=window.preparedSmokeTaps[i],p=t.edits.at(-1).patches[0],raw=window.preparedSmokeSource.bytes;
  // The supplied fixture is canonical mono PCM16; independently locate data.
  const d=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);let off=12;
  while(off+8<d.byteLength&&d.getUint32(off,true)!==0x61746164){const size=d.getUint32(off+4,true);off+=8+size+(size&1);}
  if(d.getUint32(off,true)!==0x61746164)throw Error('PCM data not found');
  const sample=k=>d.getInt16(off+8+k*2,true)/32768;
  let h=0,c=0,maxError=0;
  // Exclude initial transport startup only, not any sample of the protected
  // intervals after the first audible sample. Compare source independently.
  for(const f of t.frames)for(const q of f.quanta){
   const at=q.frame-t.first.frame+t.first.samples;
   for(let j=0;j<q.length;j++){
    const k=at+j;let src=-1;
    if(k>=p.at&&k<p.at+head){src=p.start+k-p.at;h++;}
    if(k>=p.at+p.length-tailGuard&&k<p.at+p.length){src=p.end-tailGuard+k-(p.at+p.length-tailGuard);c++;}
    if(src>=0)maxError=Math.max(maxError,Math.abs(f.pcm[q.offset+j]-sample(src)));
   }
  }
  return {head:h,tail:c,maxError,prepares:t.prepares,gaps:t.rendererGaps.length};
 },{i:protectedGraph,head,tailGuard});
 assert.equal(protectedPCM.head,head);assert.equal(protectedPCM.tail,tailGuard);assert.equal(protectedPCM.maxError,0);assert.equal(protectedPCM.gaps,0);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),2);assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),1);
 await editorNav.click();await dialog.locator('[data-studio-action=stop]').click();
 console.log('MAC_STAGE4_PROTECTED_PCM_PASS',JSON.stringify({...protectedPCM,synthetic:true,humanListening:false}));
 await dialog.locator('[data-desktop-action=timing]').click();
 const chooser=dialog.locator('[data-timing-select]'),beforeOptions=await chooser.locator('option').count();
 await dialog.locator('[data-timing-action=vowel-split]').click();
 assert.equal(await chooser.locator('option').count(),beforeOptions+1);
 await undoButton.click();assert.equal(await chooser.locator('option').count(),beforeOptions);
 await redoButton.click();assert.equal(await chooser.locator('option').count(),beforeOptions+1);
 assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),2);assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),1);
 console.log('MAC_STAGE4_PROTECTED_SPLIT_HISTORY_PASS');
 if(process.env.JWOO_STAGE5_TRIAL==='1'){
  // Save the draft WITHOUT rendering a new full WAV. Inspect actual disk
  // container and restore in a clean renderer with the real native engine.
  const draftPath=join(exportDir,'stage5-draft.jwoo');
  await app.evaluate((_electron,p)=>globalThis.jwooSmokeDownloads.paths.push(p),draftPath);
  await dialog.locator('[data-workspace-nav=project]').click();
  await dialog.locator('[data-project-title]').fill('Stage 5 draft');
  await dialog.locator('[data-save-session]').click();
  await page.waitForFunction(()=>/다운로드 요청 완료|저장 및 내용 검증 완료|저장 실패/.test(document.querySelector('[data-project-status]')?.textContent||''),{},{timeout:30000});
  await page.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent.includes('다운로드 요청 완료'),{},{timeout:3000});
  const deadline=Date.now()+30000;let saveState;
  do{saveState=await boundedCall(app.evaluate(()=>globalThis.jwooSmokeDownloads),5000,'Draft save IPC');if(saveState.done.length===4)break;await new Promise(r=>setTimeout(r,100));}while(Date.now()<deadline);
  assert.deepEqual(saveState.done.at(-1),{state:'completed',path:draftPath});
  const draft=await unpackSession(new Blob([await readFile(draftPath)]));
  assert.equal(createHash('sha256').update(draft.assets['single-source']).digest('hex'),hash);
  assert.equal(draft.state.single.pitch.output,null);assert.equal(draft.state.single.timing.output,null);
  assert.ok(draft.state.single.pitch.history.current[0].edit.dspRange);
  assert.equal(draft.state.single.timing.history.current.length,beforeOptions+1);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),2);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),1);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#file-input').setInputFiles(join(root,'J-WOO-Prepared-Test-Signal.musicxml'));
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
  await page.locator('.jwoo-vocal-launch').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
  await dialog.locator('[data-workspace-nav=project]').click();
  await dialog.locator('[data-load-project]').setInputFiles(draftPath);
  await dialog.locator('[data-project-restore]').waitFor({state:'visible'});
  await dialog.locator('[data-project-restore]').click();
  await page.waitForFunction(()=>/음원 프로젝트 복원 완료|복원 실패/.test(document.querySelector('[data-project-status]')?.textContent||''));
  assert.match(await dialog.locator('[data-project-status]').textContent(),/음원 프로젝트 복원 완료/);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.count),0);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),0);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);
  await editorNav.click();await dialog.locator('[data-desktop-action=timing]').click();
  assert.equal(await chooser.locator('option').count(),beforeOptions+1);
  await undoButton.click();assert.equal(await chooser.locator('option').count(),beforeOptions);
  await redoButton.click();assert.equal(await chooser.locator('option').count(),beforeOptions+1);
  await exportNav.click();await newGraph(()=>dialog.locator('[data-vocal-preview]').click());
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.tunes.length),0);
  assert.equal(await page.evaluate(()=>window.preparedSmokeSource.timings.length),0);
  await editorNav.click();await dialog.locator('[data-studio-action=stop]').click();
  console.log('STAGE5_DRAFT_SESSION_RESTORE_PASS',JSON.stringify({platform:process.platform,sourceExact:true,noFullRender:true,protectedSplit:true,physical:false}));
  // Start a fresh long synthetic score; no test PCM is shipped or uploaded.
  await page.reload({waitUntil:'domcontentloaded'});
  const longPath=join(exportDir,'long48.musicxml');
  const xml=await readFile(join(root,'J-WOO-Prepared-Test-Signal.musicxml'),'utf8');
  const measures=Array.from(xml.matchAll(/<measure number="\d+">[\s\S]*?<\/measure>/g),x=>x[0]);
  assert.equal(measures.length,2);
  const repeated=Array.from({length:20},(_,i)=>(i===0?measures[0]:measures[1]).replace(/number="\d+"/,'number="'+(i+1)+'"')).join('\n');
  await writeFile(longPath,xml.replace(/<measure number="1">[\s\S]*?<\/measure>\s*<measure number="2">[\s\S]*?<\/measure>/,repeated));
  await page.locator('#file-input').setInputFiles(longPath);
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
  await page.locator('.jwoo-vocal-launch').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
  await dialog.locator('[data-render]').click();
  await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:60000});
  assert.equal(await page.evaluate(()=>Number(document.querySelector('[data-studio-seek]').max)),48);
  async function seek(sec){await dialog.locator('[data-studio-seek]').evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},sec);}
  // Real full 48s playback, including a timing edit crossing the first
  // handoff and a new gain revision for a future slot during playback.
  await dialog.locator('[data-desktop-action=timing]').click();
  const selectAnalysis=async i=>dialog.locator('[data-analysis-note]').evaluate((el,i)=>{el.value=String(i);el.dispatchEvent(new Event('change',{bubbles:true}));},i);
  await selectAnalysis(4);
  await changeField(length,2.2);
  await dialog.locator('[data-desktop-action=pitch]').click();
  await selectAnalysis(5);
  await seek(0);
  const longA=await newGraph(()=>dialog.locator('[data-studio-action=play-live]').click());
  await page.waitForFunction(i=>window.preparedSmokeTaps[i].slots.length===2,longA,{timeout:8000});
  await changeField(gain,-6);
  await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i];return t.slotEdits.some(e=>e.slot>0&&e.gainMin===-6);},longA,{timeout:8000});
  await page.waitForFunction(i=>{const t=window.preparedSmokeTaps[i];return t.done||document.querySelector('[data-tuning-panel]')?.dataset.livePreviewFailure;},longA,{timeout:65000});
  const longResult=await page.evaluate(i=>{
   const t=window.preparedSmokeTaps[i],raw=window.preparedSmokeSource.bytes,d=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
   let off=12;while(off+8<d.byteLength&&d.getUint32(off,true)!==0x61746164){const size=d.getUint32(off+4,true);off+=8+size+(size&1);}
   const source=k=>d.getInt16(off+8+k*2,true)/32768;
   let dry=0,peak=0,quiet=0,quietPeak=0,gainN=0,sourceEnergy=0,outputEnergy=0,previous=null,captureGaps=0,covered=0;
   for(const f of t.frames)for(const q of f.quanta){
    if(!t.first||q.frame<t.first.frame)continue;
    const at=q.frame-t.first.frame+t.first.samples;if(at>=48*48000)continue;
    if(previous!==null&&q.frame!==previous+128)captureGaps++;previous=q.frame;
    for(let j=0;j<q.length&&at+j<48*48000;j++){
     const k=at+j,x=f.pcm[q.offset+j];covered++;
     if(k<9.6*48000-1024||k>=14.4*48000+1024){dry++;peak=Math.max(peak,Math.abs(x-source(k)));}
     if(k>=11.84*48000&&k<11.96*48000){quiet++;quietPeak=Math.max(quietPeak,Math.abs(x));}
     if(k>=12.5*48000&&k<13.5*48000){gainN++;sourceEnergy+=source(k)**2;outputEnergy+=x*x;}
    }
   }
   return {done:t.done,first:t.first,handoffs:t.handoffs,slots:t.slots,slotEdits:t.slotEdits,dry,peak,quiet,quietPeak,gainN,gainRatio:Math.sqrt(outputEnergy/sourceEnergy),covered,captureGaps,gaps:t.rendererGaps.length,tunes:window.preparedSmokeSource.tunes.length,timings:window.preparedSmokeSource.timings.length,failure:document.querySelector('[data-tuning-panel]')?.dataset.livePreviewFailure};
  },longA);
  console.log('STAGE5_CONTINUOUS_EVIDENCE',JSON.stringify(longResult));
  assert.equal(longResult.done?.samples,48*48000);assert.equal(longResult.first.samples,0);
  assert.equal(longResult.gaps,0);assert.equal(longResult.captureGaps,0);assert.ok(longResult.covered>=48*48000-1024);
  assert.ok(longResult.handoffs.length>=4&&longResult.slots.length===longResult.handoffs.length+1);
  for(const [i,h] of longResult.handoffs.entries()){const slot=longResult.slots[i+1];assert.equal(h.samples,slot.slot+slot.begin);assert.equal(h.frame-longResult.first.frame,h.samples);}
  assert.ok(longResult.dry>1000000&&longResult.peak<=2**-22);
  assert.ok(longResult.quiet>4000&&longResult.quietPeak<1e-6);
  assert.ok(longResult.gainN>40000&&Math.abs(longResult.gainRatio-10**(-6/20))<.015);
  assert.equal(longResult.tunes,0);assert.equal(longResult.timings,0);
  assert.equal(await page.evaluate(()=>window.preparedSmokeTaps.length),1,'Continuous playback must retain a single graph');
  console.log('STAGE5_LONG_CONTINUOUS_TRANSPORT_PASS',JSON.stringify({platform:process.platform,seconds:48,continuous:true,handoffs:longResult.handoffs.length,covered:longResult.covered,dryMaxError:longResult.peak,gaps:0,noFullRender:true,physical:false}));
  // Distant seek still explicitly restarts a bounded loop or stream; no
  // silent transport jump. Repeat a long song's selected note with backing.
  await seek(35);
  const longB=await newGraph(()=>dialog.locator('[data-studio-action=play-live]').click());
  await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]').dataset.studioPosition)>35);
  await page.waitForFunction(i=>window.preparedSmokeTaps[i].frames.length>=10,longB);
  await dialog.locator('[data-studio-action=stop]').click();
  console.log('STAGE5_LONG_DISTANT_SEEK_PASS',JSON.stringify({platform:process.platform,physical:false}));
 }
}catch(error){
 trialFailure=error;
 throw error;
}finally{
 // Measure clean native exit independently of Playwright's transport. A
 // stuck CDP close call cannot be interpreted as a successful trial.
 const proc=app.process(),alive=()=>proc.exitCode===null&&proc.signalCode===null;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function withDeadline(task,ms,label){
  let timer;try{return await Promise.race([task,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error(label)),ms);
  })]);}finally{clearTimeout(timer);}
 }
 let cleanupError=null;
 try{
  console.log('MAC_PREPARED_STUDIO_SHUTDOWN_BEGIN',JSON.stringify({trialFailed:!!trialFailure,pid:proc.pid}));
  if(alive()){
   await withDeadline(app.evaluate(({app,dialog,Menu})=>{
    dialog.showMessageBox=async()=>({response:1});
    // Invoke the real application menu handler rather than rely on a
    // delayed/unref'ed app.quit event. Do not force-close the engine.
    const quit=Menu.getApplicationMenu().items[0]?.submenu?.items[0];
    if(!quit||typeof quit.click!=='function')throw Error('Native quit action unavailable');
    setTimeout(()=>quit.click(),100);
   }),8000,'Could not request the normal Electron quit action');
   const until=Date.now()+30000;
   while(alive()&&Date.now()<until)await wait(100);
  }
  assert.equal(proc.exitCode,0,'Electron did not complete its normal shutdown');
  assert.equal(proc.signalCode,null,'A force-stopped app cannot pass shutdown');
  // A clean exit in the product happens only after the engine child stops.
  // Check the two isolated loopback listeners too before the next trial.
  for(const port of [19470,19474]){
   const probe=await new Promise(resolve=>{
    const socket=createConnection({host:'127.0.0.1',port});
    const done=closed=>{socket.destroy();resolve(closed);};
    socket.once('connect',()=>done(false));
    socket.once('error',error=>done(error.code==='ECONNREFUSED'));
    socket.setTimeout(3000,()=>done(false));
   });
   assert.equal(probe,true,'Isolated listener did not close: '+port);
  }
  console.log('MAC_PREPARED_STUDIO_CLEAN_SHUTDOWN_PASS',JSON.stringify({exitCode:proc.exitCode,portCount:2}));
 }catch(error){
  cleanupError=error;
  if(alive())try{console.error('PREPARED_SHUTDOWN_PHASES',JSON.stringify(await withDeadline(app.evaluate(()=>globalThis.jwooCloseTrace??[]),3000,'Shutdown diagnostics unavailable')));}catch(e){console.error('PREPARED_SHUTDOWN_TRACE_UNAVAILABLE',e.message);}
  console.error('MAC_PREPARED_STUDIO_SHUTDOWN_FAILED',JSON.stringify({message:error.message,exitCode:proc.exitCode,signal:proc.signalCode}));
 }finally{
  // Emergency cleanup only. It cannot make a failing trial pass.
  if(alive()){proc.kill('SIGTERM');for(let i=0;i<20&&alive();i++)await wait(100);if(alive())proc.kill('SIGKILL');}
  try{await withDeadline(app.close(),5000,'Playwright connection disposal did not finish');}
  catch(error){
   // A disconnected target is expected after the clean native exit.
   if(alive()||!/(has been closed|connection closed|target closed)/i.test(error.message)){
    console.error('MAC_PREPARED_STUDIO_DRIVER_DISPOSAL',error.message);cleanupError??=error;
   }
  }
  await rm(exportDir,{recursive:true,force:true,maxRetries:3,retryDelay:150});
 }
 if(cleanupError&&!trialFailure)throw cleanupError;
}
