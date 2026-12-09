// Private, disposable CI audio experiment using the existing pinned catalog.
// No voice assets or generated WAVs are uploaded; acoustic quality is human-reviewed.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {VOICE_CATALOG} from '../vocal-engine/voice-catalog.mjs';
import {validatePlan,STYLES} from '../src/vocal-core.js';
import {pronunciationComparison} from '../src/vocal-korean-pronunciation.js';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import JSZip from 'jszip';
import {unpackSession} from '../src/vocal-session.js';
import {readPcmWav,tempoMidi,timelineFor} from '../src/vocal-workflow.js';
import {mapAnalysisToScore,midiFromHz} from '../src/vocal-analysis.js';
export async function verifyNativePronunciation(page,mark,{application,root}){
 if(process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.env.JWOO_DESKTOP_NATIVE_PRONUNCIATION!=='1')throw Error('Private hosted pronunciation gate only');
 const model=VOICE_CATALOG.find(m=>m.id==='tiger-v106');
 assert.equal(model.usageScope,'private-noncommercial');
 const json=async(route,body=null,status=200)=>{
  const r=await page.evaluate(async({route,body})=>{
   const reply=await fetch('http://127.0.0.1:19470'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer desktop-window',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(135000)});
   return {status:reply.status,data:await reply.json()};
  },{route,body});
  assert.equal(r.status,status,route);return r.data;
 };
 mark('pronunciation-consent-gate');
 const input={modelId:model.id,termsRevision:model.termsRevision,accepted:true};
 await json('/install',{...input,accepted:false},400);
 mark('pronunciation-install');
 const started=await json('/install',input,202);assert.ok(started.job.jobId);
 let job;
 for(let i=0;i<900;i++){job=(await json('/install/status')).job;if(['installed','failed','cancelled'].includes(job?.state))break;await sleep(1000);}
 assert.equal(job?.state,'installed',String(job?.error||'installation did not finish'));assert.equal(job.received,model.assets[0].bytes);
 const {voices}=await json('/voices'),voice=voices.find(v=>v.catalogId===model.id);
 assert.ok(voice);assert.equal(voice.phonemizer,'diffsinger-dictionary');assert.equal(voice.gender,'남성');
 const plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120}],notes:[
  {position:480,duration:480,tone:48,lyric:'같'},{position:960,duration:480,tone:50,lyric:'이'},
  {position:1920,duration:480,tone:48,lyric:'국'},{position:2400,duration:480,tone:50,lyric:'물'},
  {position:2880,duration:480,tone:48,lyric:'빛'}
 ]});
 const pair=pronunciationComparison(plan,voice);assert.ok(pair.changes.length>=3);
 const results=[];
 for(const [label,p] of [['A',pair.a],['B',pair.b]]){
  mark('pronunciation-render-'+label);
  const observed=await page.evaluate(async({plan,modelId,style})=>{
   const headers={Authorization:'Bearer desktop-window'};
   const r=await fetch('http://127.0.0.1:19470/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan,modelId,style}),signal:AbortSignal.timeout(600000)});
   if(!r.ok)throw Error('render HTTP '+r.status);
   const wav=await r.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',wav)),v=>v.toString(16).padStart(2,'0')).join('');
   const a=await fetch('http://127.0.0.1:19470/analyze',{method:'POST',headers:{...headers,'Content-Type':'audio/wav'},body:wav,signal:AbortSignal.timeout(135000)});
   if(!a.ok)throw Error('analyze HTTP '+a.status);
   const o=await a.json();return {hash,source:o.sourceSha256,rate:o.rate,samples:o.samples,bytes:wav.byteLength,voiced:o.frames.filter(f=>f[0]>0).length};
  },{plan:p,modelId:voice.id,style:STYLES.neutral});
  assert.equal(observed.hash,observed.source);assert.ok(observed.voiced>0&&observed.samples>0&&observed.bytes>44);results.push(observed);
 }
 assert.equal(results[0].rate,results[1].rate);assert.equal(results[0].samples,results[1].samples);
 assert.notEqual(results[0].hash,results[1].hash,'Candidate must produce a distinct native output');
 await verifyPronunciationUI(page,mark,voice);
 const archiveProof=await verifyNativeDirectEditing(page,mark,voice,{application,root});
 console.log(JSON.stringify({status:'PASS_DESKTOP_NATIVE_PRONUNCIATION_AB',actualNative:true,model:voice.catalogId,matchedScore:true,sourceExact:true,changes:pair.changes.length,results,humanListening:'NOT_RUN',qualityImproved:'UNKNOWN',releaseAuthorized:false}));
 return archiveProof;
}

// Capture the genuine fetch response at its origin, before Chromium's network
// inspector may discard the body. Return the untouched response to the app.
async function observeNativeResponses(page,paths){
 await page.evaluate(paths=>{
  if(window.__jwooNativeResponseObservation)throw Error('Response observer already installed');
  const original=window.fetch,records=[];
  window.__jwooNativeResponseObservation={records,restore:()=>{window.fetch=original;delete window.__jwooNativeResponseObservation;}};
  window.fetch=async function(input,init){
   const response=await Reflect.apply(original,this,[input,init]);
   const url=String(input);
   if(init?.method==='POST'&&paths.some(p=>url==='http://127.0.0.1:19470'+p)&&response.ok){
    const clone=response.clone(),bytes=await clone.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    records.push({url,status:response.status,bytes:bytes.byteLength,hash,...(url.endsWith('/analyze')?{json:JSON.parse(new TextDecoder().decode(bytes))}:{})});
   }
   return response;
  };
 },paths);
}
async function observedResponses(page,path){
 return page.evaluate(path=>window.__jwooNativeResponseObservation.records.filter(r=>r.url==='http://127.0.0.1:19470'+path),path);
}
async function restoreNativeResponses(page){
 await page.evaluate(()=>window.__jwooNativeResponseObservation?.restore()).catch(()=>{});
}
// Exercise the real packaged UI, not a mocked bridge or a direct API substitute.
async function verifyPronunciationUI(page,mark,voice){
 mark('pronunciation-ui-score');
 const notes=[['C','같'],['D','이'],['E','국'],['F','물']].map(([step,lyric])=>'<note><pitch><step>'+step+'</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><lyric number="1"><text>'+lyric+'</text></lyric></note>').join('');
 const fixture=Buffer.from('<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Vocal</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction><sound tempo="120"/></direction>'+notes+'</measure></part></score-partwise>');
 const renders=[],errors=[];
 const collect=r=>{if(r.url()==='http://127.0.0.1:19470/render'&&r.request().method()==='POST')renders.push(r);};
 const onError=e=>errors.push(String(e));
 page.on('response',collect);page.on('pageerror',onError);
 await observeNativeResponses(page,['/render']);
 try{
  await page.locator('#file-input').setInputFiles({name:'pronunciation-ui.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'),{},{timeout:30000});
  await page.locator('.jwoo-vocal-launch').click();
  const d=page.locator('.jwoo-vocal-dialog');
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'),{},{timeout:30000});
  if(await d.getAttribute('data-desktop-settings')!=='library')await d.locator('[data-workspace-nav=library]').click();
  await d.locator('[data-gender]').selectOption('남성');
  assert.equal(await d.locator('[data-model]').inputValue(),voice.id);
  await d.locator('[data-desktop-action=review]').click();
  const ab=d.locator('[data-pronunciation-ab]'),info=d.locator('[data-region-info]');
  // The voice library asynchronously checks installed assets on opening.
  // Require the actual control to become usable; do not bypass its lock.
  try{
   await page.waitForFunction(()=>{const b=document.querySelector('[data-pronunciation-ab]');return !!b&&!b.disabled;},{},{timeout:30000});
  }catch(e){
   const state=await d.evaluate(x=>({library:x.querySelector('[data-library-status]')?.textContent,job:x.querySelector('[data-library-job-state]')?.textContent,status:x.querySelector('[data-status]')?.textContent,model:x.querySelector('[data-model]')?.value,review:x.dataset.desktopSettings}));
   throw Error('Pronunciation control did not become ready: '+JSON.stringify(state),{cause:e});
  }
  assert.ok(await ab.isEnabled());
  mark('pronunciation-ui-render');
  await ab.click();
  await page.waitForFunction(()=>document.querySelector('[data-region-info]')?.textContent.includes('프로젝트는 변경하지 않았습니다.'),{},{timeout:600000});
  assert.ok((await info.textContent()).includes('A 원본 / B 발음 후보'));
  assert.equal(renders.length,2);
  const a=renders[0].request().postDataJSON(),b=renders[1].request().postDataJSON();
  assert.equal(a.modelId,voice.id);assert.equal(b.modelId,voice.id);assert.deepEqual(a.style,b.style);
  const expected=pronunciationComparison(a.plan,voice);assert.deepEqual(b.plan,expected.b);
  for(const r of renders)assert.equal(r.status(),200);
  const captured=await observedResponses(page,'/render');assert.equal(captured.length,2);const [wa,wb]=captured;assert.ok(wa.bytes>44&&wb.bytes>44);assert.equal(wa.bytes,wb.bytes);assert.notEqual(wa.hash,wb.hash);
  mark('pronunciation-ui-listen');
  const audio=d.locator('[data-review-audio]');
  await d.locator('[data-compare-play=A]').click();
  await page.waitForFunction(()=>{const a=document.querySelector('[data-review-audio]');return a&&!a.paused&&a.currentTime>.02;},{},{timeout:15000});
  const src=await audio.getAttribute('src');assert.ok(src?.startsWith('blob:'));
  await d.locator('[data-compare-play=B]').click();
  await page.waitForFunction(old=>{const a=document.querySelector('[data-review-audio]');return a&&!a.paused&&a.src!==old&&a.currentTime>.02;},src,{timeout:15000});
  await d.locator('[data-compare-clear]').click();
  assert.ok(await audio.evaluate(a=>a.paused));
  assert.equal(renders.length,2);
  assert.deepEqual(errors,[]);
  await d.locator('[data-close]').click();
  console.log('PASS_DESKTOP_NATIVE_PRONUNCIATION_UI matchedPayload=true nativeWav=true twoSlots=true playback=true humanListening=false');
 }finally{await restoreNativeResponses(page);page.off('response',collect);page.off('pageerror',onError);}
}

// One isolated note with silence on both sides. Require actual native timing
// responses, destination-aware hit testing and real browser audio scheduling.
async function verifyNativeDirectEditing(page,mark,voice,{application,root}){
 mark('direct-edit-score');
 const fixture=await readFile(new URL('../tests/fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
 const calls=[],errors=[];
 const collect=r=>{const u=new URL(r.url());if(u.origin==='http://127.0.0.1:19470'&&['/render','/analyze','/timing','/tune'].includes(u.pathname)&&r.request().method()==='POST')calls.push(r);};
 const onError=e=>errors.push(String(e));page.on('response',collect);page.on('pageerror',onError);
 // Chromium's Network.requestWillBeSent omits Blob upload bytes on some
 // platforms. Observe the immutable Blob before passing the original arguments
 // to the genuine fetch; no request, response or native engine is substituted.
 await page.evaluate(()=>{
  if(window.__jwooTimingObservation)throw Error('Observer already installed');
  const original=window.fetch,records=[];
  window.__jwooTimingObservation={records,restore:()=>{window.fetch=original;delete window.__jwooTimingObservation;}};
  window.fetch=async function(input,init){
   if(String(input)==='http://127.0.0.1:19470/timing'&&init?.method==='POST'){
    if(!(init.body instanceof Blob))throw Error('Expected timing Blob');
    const prefix=await init.body.slice(0,4).arrayBuffer(),size=new DataView(prefix).getUint32(0,true);
    if(size<1||size>2*1024*1024||size+4>=init.body.size)throw Error('Invalid timing metadata length');
    const metadata=JSON.parse(await init.body.slice(4,4+size).text());
    records.push(metadata);
   }
   return Reflect.apply(original,this,[input,init]);
  };
 });
 await observeNativeResponses(page,['/render','/analyze','/timing','/tune']);
 try{
  await page.locator('#file-input').setInputFiles({name:'direct-edit.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'),{},{timeout:30000});
  await page.locator('.jwoo-vocal-launch').click();
  const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]'),tp=d.locator('[data-timing-panel]'),canvas=d.locator('[data-analysis-canvas]');
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종')||document.querySelector('[data-model]')?.value!==''&&document.querySelector('[data-engine]')?.textContent==='로컬 엔진 감지됨',{},{timeout:30000});
  if(await d.getAttribute('data-desktop-settings')!=='library')await d.locator('[data-workspace-nav=library]').click();
  await d.locator('[data-gender]').selectOption('남성');
  assert.equal(await d.locator('[data-model]').inputValue(),voice.id);
  await d.locator('[data-render]').click({timeout:30000});
  mark('direct-edit-render');
  await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:600000});
  const render=calls.find(r=>r.url().endsWith('/render')),analyze=calls.find(r=>r.url().endsWith('/analyze'));
  assert.equal(render.status(),200);assert.equal(analyze.status(),200);
  const rendered=await observedResponses(page,'/render'),analyses=await observedResponses(page,'/analyze');assert.equal(rendered.length,1);assert.equal(analyses.length,1);const plan=render.request().postDataJSON().plan,obs=analyses[0].json;assert.equal(obs.sourceSha256,rendered[0].hash);const map=mapAnalysisToScore(obs,plan),n=map.notes[0];
  assert.equal(map.notes.length,1);assert.ok(Number.isFinite(n.centerCents)&&n.scoreStart>=.4);
  await page.waitForFunction(()=>{const c=document.querySelector('[data-analysis-canvas]'),d=document.querySelector('.jwoo-vocal-dialog');return d?.dataset.desktopEditor==='actual'&&d.dataset.desktopSettings==='closed'&&c&&Math.abs(c.clientHeight-Number(c.dataset.logicalHeight))<=2&&document.querySelector('[data-tuning-panel]')?.dataset.tuningMode==='smart';});
  let lo=n.tone,hi=n.tone;for(const f of obs.frames)if(f[0]){const m=midiFromHz(f[0]);lo=Math.min(lo,m);hi=Math.max(hi,m);}
  let min=Math.max(0,Math.floor(lo)-3),max=Math.min(127,Math.ceil(hi)+3);if(max-min<12){min=Math.max(0,min-3);max=Math.min(127,max+3);}
  min=Number(await canvas.getAttribute('data-pitch-min'));max=Number(await canvas.getAttribute('data-pitch-max'));assert.ok(Number.isFinite(min)&&Number.isFinite(max)&&max>min);
  async function point(sec){const b=await canvas.boundingBox(),w=Math.max(280,await canvas.evaluate(c=>c.clientWidth)),span=Number(await canvas.getAttribute('data-view-span')),start=Number(await canvas.getAttribute('data-view-start'));const h=Number(await canvas.getAttribute('data-logical-height')),top=Number(await canvas.getAttribute('data-pitch-top')),bottom=Number(await canvas.getAttribute('data-pitch-bottom'));assert.ok(b&&span>0&&h>0&&bottom>top);return {x:b.x+(48+(sec-start)/span*(w-56))*b.width/w,y:b.y+(bottom-(n.centerCents/100-min)/(max-min)*(bottom-top))*b.height/h,px:(w-56)/span*b.width/w};}
  async function drag(sec,delta){const p=await point(sec);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+delta*p.px,p.y,{steps:8});await page.mouse.up();}
  async function timingResult(count,expectedSegments=1){
   await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-timing-panel]')?.dataset.timingState),{},{timeout:150000});
   assert.equal(await tp.getAttribute('data-timing-state'),'ready',await tp.locator('[data-timing-status]').textContent());
   const times=calls.filter(r=>r.url().endsWith('/timing'));assert.equal(times.length,count);
   const r=times.at(-1);assert.equal(r.status(),200);
   const records=await page.evaluate(()=>window.__jwooTimingObservation.records);assert.equal(records.length,count);
   const meta=records.at(-1);assert.equal(meta.segments.length,expectedSegments);
   const outputs=await observedResponses(page,'/timing');assert.equal(outputs.length,count);const output=outputs.at(-1);assert.ok(output.bytes>44);assert.equal(await tp.getAttribute('data-timing-sha'),output.hash);
   return expectedSegments===1?meta.segments[0]:meta.segments;
  }
  mark('direct-edit-pitch');
  const pitchPanel=d.locator('[data-tuning-panel]'),pitchPoint=await point((n.scoreStart+n.scoreEnd)/2);
  const bounds=await canvas.boundingBox();assert.ok(bounds);
  const geometry=await canvas.evaluate(c=>({min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),width:c.clientWidth}));
  console.log('NATIVE_PITCH_GEOMETRY '+JSON.stringify({geometry,centerMidi:n.centerCents/100,hitCanvas:await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.matches('[data-analysis-canvas]')===true,pitchPoint)}));
  assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.matches('[data-analysis-canvas]')===true,pitchPoint),'Measured note center is not on visible canvas');
  await page.mouse.move(pitchPoint.x,pitchPoint.y);await page.mouse.down();await page.mouse.move(pitchPoint.x,pitchPoint.y-(Number(await canvas.getAttribute('data-pitch-bottom'))-Number(await canvas.getAttribute('data-pitch-top')))/(max-min)*bounds.height/Number(await canvas.getAttribute('data-logical-height')),{steps:8});await page.mouse.up();
  assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit','Actual pointer must commit a pitch edit');assert.ok(Math.abs(Number(await canvas.getAttribute('data-smart-delta'))-100)<=10,'One semitone drag must request about 100 cents');
  await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState),{},{timeout:150000});
  assert.equal(await pitchPanel.getAttribute('data-tuning-state'),'ready',await pitchPanel.locator('[data-tuning-status]').textContent());
  assert.equal(await pitchPanel.getAttribute('data-tuning-edits'),'1');
  const tuned=await observedResponses(page,'/tune');assert.equal(tuned.length,1);assert.notEqual(tuned[0].hash,rendered[0].hash);assert.equal(await pitchPanel.getAttribute('data-tuning-sha'),tuned[0].hash);
  const tuningAnalyses=await observedResponses(page,'/analyze');assert.equal(tuningAnalyses.at(-1).json.sourceSha256,tuned[0].hash);
  await d.locator('[data-desktop-action=pitch]').click();
  await pitchPanel.locator('[data-tuning-action=reset-all]').click();
  await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState)&&document.querySelector('[data-tuning-panel]')?.dataset.tuningEdits==='0',{},{timeout:150000});
  assert.equal(await pitchPanel.getAttribute('data-tuning-state'),'ready',await pitchPanel.locator('[data-tuning-status]').textContent());
  assert.equal((await observedResponses(page,'/tune')).at(-1).hash,rendered[0].hash,'Neutral pitch reset must return original PCM bytes');
  mark('direct-edit-move');
  await drag((n.scoreStart+n.scoreEnd)/2,-.2);
  const moved=await timingResult(1);assert.ok(Math.abs(moved.at/obs.rate-(n.scoreStart-.2))<=.02);
  mark('direct-edit-split-merge-history');
  await d.locator('[data-timing-action=split]').click();
  const parts=await timingResult(2,2);assert.equal(parts[0].start,moved.start);assert.equal(parts[1].end,moved.end);assert.equal(parts[0].at,moved.at);assert.equal(parts[0].at+parts[0].length,parts[1].at);assert.equal(parts[0].length+parts[1].length,moved.length);
  await d.locator('[data-timing-action=merge]').click();assert.deepEqual(await timingResult(3),moved);
  await d.locator('[data-desktop-action=timing]').click();
  await tp.locator('[data-timing-action=undo]').click();assert.deepEqual(await timingResult(4,2),parts);
  await tp.locator('[data-timing-action=redo]').click();assert.deepEqual(await timingResult(5),moved);
  await d.locator('[data-desktop-action=pitch]').click();
  mark('direct-edit-resize-destination');
  const edge=(moved.at+moved.length)/obs.rate;
  await drag(edge-.005,.1);
  const resized=await timingResult(6);assert.equal(resized.at,moved.at);assert.ok(Math.abs(resized.length/obs.rate-(moved.length/obs.rate+.1))<=.02);
  mark('direct-edit-audition-destination');
  const p=await point((resized.at/obs.rate+n.scoreStart)/2);
  await page.mouse.click(p.x,p.y);
  await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited',{},{timeout:5000});
  assert.ok(Math.abs(Number(await tp.getAttribute('data-timing-start'))-resized.at/obs.rate)<.011);
  assert.equal(await tp.getAttribute('data-timing-loop'),'false');
  await panel.locator('[data-studio-action=stop]').click();
  const finalAudio=(await observedResponses(page,'/timing')).at(-1);
  await verifyNativeSessionExport({page,mark,application,root,d,panel,tp,plan,sourceHash:rendered[0].hash,editedHash:finalAudio.hash,calls});
  assert.deepEqual(errors,[]);
  await d.locator('[data-close]').click();
  console.log('PASS_DESKTOP_NATIVE_DIRECT_EDIT moved=true resizedDestination=true auditionDestination=true actualTiming=true nativePitch=true neutralPitchReset=true split=true merge=true undo=true redo=true humanListening=false');
  await verifyNativeGroupedEditing({page,mark,voice,fixture,calls,errors});
  return {sourceHash:rendered[0].hash,editedHash:finalAudio.hash,fixture};
 }finally{
  await restoreNativeResponses(page);
  await page.evaluate(()=>window.__jwooTimingObservation?.restore()).catch(()=>{});
  page.off('response',collect);page.off('pageerror',onError);
 }
}

 // Real Electron save and load, retaining native-generated/edited WAV bytes.
 // Intercept only the OS destination chooser; no engine or renderer substitution.
 const digest=b=>createHash('sha256').update(b).digest('hex');
 async function nativeSave(application,button,destination,read){
  await application.evaluate(({dialog},dest)=>{dialog.showSaveDialogSync=()=>dest;},destination);
  await button.click();
  let error;
  for(let i=0;i<120;i++){
   try{return await read(await readFile(destination));}catch(e){error=e;}
   await sleep(250);
  }
  throw Error('Native save verification failed: '+String(error));
 }
 async function verifyNativeSessionExport({page,mark,application,root,d,panel,tp,plan,sourceHash,editedHash,calls}){
  mark('native-session-save');
  assert.notEqual(sourceHash,editedHash);
  const loop=panel.locator('[data-studio-action=loop-toggle]');
  assert.equal(await loop.getAttribute('aria-pressed'),'false');
  await loop.click();
  assert.equal(await loop.getAttribute('aria-pressed'),'true');
  await d.locator('[data-workspace-nav=project]').click();
  await d.locator('[data-project-title]').fill('Native edited session');
  const file=path.join(root,'native-edited.jwoo');
  const session=await nativeSave(application,d.locator('[data-save-session]'),file,async b=>{
   const project=await unpackSession(new Blob([b]));
   assert.equal(digest(project.assets['single-source']),sourceHash);
   assert.equal(digest(project.assets['single-timing']),editedHash);
   return {bytes:b,project};
  });
  assert.equal(session.project.state.single.timing.loop.loop,true);
  assert.equal(session.project.project.tracks.length,0,'Exercise valid single-vocal session without ensemble tracks');
  assert.deepEqual(session.project.state.ensemble,[]);
  const previousCalls=calls.length;
  mark('native-session-corruption-rejection');
  const corrupt=Buffer.from(session.bytes);corrupt[corrupt.length-1]^=1;
  const input=d.locator('[data-load-project]');
  await input.setInputFiles({name:'corrupt.jwoo',mimeType:'application/octet-stream',buffer:corrupt});
  await page.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent.includes('복원 차단'));
  assert.equal(await d.locator('[data-project-restore]').isVisible(),false);
  assert.equal(await tp.getAttribute('data-timing-sha'),editedHash);
  mark('native-session-restore');
  await input.setInputFiles(file);
  await d.locator('[data-project-restore]').waitFor({state:'visible'});
  await d.locator('[data-project-restore]').click();
  await page.waitForFunction(()=>/음원 프로젝트 복원 완료|복원 실패/.test(document.querySelector('[data-project-status]')?.textContent||''));
  const restoreStatus=await d.locator('[data-project-status]').textContent();
  assert.ok(restoreStatus.includes('음원 프로젝트 복원 완료'),restoreStatus);
  assert.equal(await d.locator('[data-project-title]').inputValue(),'Native edited session');
  assert.equal(await tp.getAttribute('data-timing-sha'),editedHash);
  assert.equal(await loop.getAttribute('aria-pressed'),'true');
  assert.equal(calls.length,previousCalls,'Restore must not rerender or reanalyze');
  mark('native-logic-export');
  if(await d.getAttribute('data-desktop-settings')!=='export')await d.locator('[data-workspace-nav=export]').click();
  const zip=await nativeSave(application,d.locator('[data-logic]'),path.join(root,'native-logic.zip'),b=>JSZip.loadAsync(b,{checkCRC32:true}));
  assert.deepEqual(Object.keys(zip.files).sort(),['01-Vocal-from-score-start.wav','02-Tempo-map.mid','03-Timeline.json','README.txt'].sort());
  const wav=await zip.file('01-Vocal-from-score-start.wav').async('uint8array'),midi=await zip.file('02-Tempo-map.mid').async('uint8array'),manifest=JSON.parse(await zip.file('03-Timeline.json').async('string'));
  const original=readPcmWav(session.project.assets['single-timing']),aligned=readPcmWav(wav),timeline=timelineFor(plan);
  const offset=Math.round(timeline.offsetSeconds*original.rate);
  assert.equal(aligned.rate,original.rate);assert.equal(aligned.channels,original.channels);
  assert.equal(aligned.frames,Math.max(Math.round(timeline.totalSeconds*original.rate),offset+original.frames));
  assert.equal(manifest.audio.offsetFrames,offset);assert.equal(manifest.audio.frames,aligned.frames);
  for(let f=0;f<aligned.frames;f++)for(let c=0;c<aligned.channels;c++)assert.equal(aligned.sample(f,c),original.sample(f-offset,c));
  assert.deepEqual(midi,tempoMidi(plan));
  assert.equal(manifest.revision.sourceSha256,sourceHash);assert.equal(manifest.revision.outputSha256,editedHash);assert.equal(manifest.revision.alignedSha256,digest(wav));assert.equal(manifest.revision.edited,true);
  assert.equal(calls.length,previousCalls);
  mark('native-archive-exact');
  await d.locator('[data-workspace-nav=project]').click();
  const archived=d.locator('[data-desktop-archive] [data-archive-id]').filter({has:page.locator('[data-archive-action=edited]')});
  assert.ok(await archived.count()>=1,'Protected archive missing: '+JSON.stringify(await d.locator('[data-desktop-archive]').evaluate(e=>({text:e.textContent,count:e.querySelectorAll('[data-archive-id]').length,edited:e.querySelectorAll('[data-archive-action=edited]').length}))));
  const row=archived.first();
  await nativeSave(application,row.locator('[data-archive-action=source]'),path.join(root,'native-archive-source.wav'),b=>{assert.equal(digest(b),sourceHash);return true;});
  await nativeSave(application,row.locator('[data-archive-action=edited]'),path.join(root,'native-archive-edited.wav'),b=>{assert.equal(digest(b),editedHash);return true;});
  assert.equal(calls.length,previousCalls);
  await d.locator('[data-archive-checkpoint=save]').click();await page.waitForFunction(()=>document.querySelector('[data-archive-checkpoint-status]')?.textContent.includes('저장 및 해시 검증 완료'),{},{timeout:30000});assert.equal(calls.length,previousCalls);
  console.log('PASS_DESKTOP_NATIVE_ARCHIVE sourceExact=true editedExact=true noRerender=true sessionOnly=true');
  // Only a disposable fixture row is released after exact WAV and checkpoint saves.
  page.once('dialog',modal=>modal.accept());await row.locator('[data-archive-action=release]').click();await page.waitForFunction(()=>document.querySelector('.jwoo-vocal-dialog').dataset.protectedAudioCount==='0');
  console.log('PASS_DESKTOP_NATIVE_SESSION_LOGIC sourceExact=true editedExact=true corruptRejected=true restoredLoop=true noRerender=true alignedSamples=true tempoMidi=true actualLogicImport=false humanListening=false');
 }

async function verifyNativeGroupedEditing({page,mark,voice,fixture,calls,errors}){
 mark('native-group-score');
 // Leading and trailing silence allow a legal joint movement of both notes.
 const multi=fixture;
 const before={render:(await observedResponses(page,'/render')).length,analysis:(await observedResponses(page,'/analyze')).length,tune:(await observedResponses(page,'/tune')).length,timing:(await observedResponses(page,'/timing')).length};
 await page.locator('#file-input').setInputFiles({name:'native-group.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:multi});await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]'),canvas=d.locator('[data-analysis-canvas]'),tp=d.locator('[data-timing-panel]'),pitch=d.locator('[data-tuning-panel]');
 await page.waitForFunction(()=>document.querySelector('[data-analysis-canvas]')?.dataset.planNotes==='1');
 if(await d.getAttribute('data-desktop-settings')!=='library')await d.locator('[data-workspace-nav=library]').click();await d.locator('[data-gender]').selectOption('남성');assert.equal(await d.locator('[data-model]').inputValue(),voice.id);
 await d.locator('[data-workspace-nav=editor]').click();await panel.locator('[data-desktop-view-fit]').click();const g0=await canvas.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),span:Number(c.dataset.viewSpan),start:Number(c.dataset.viewStart)})),r0=await canvas.boundingBox(),midi=Number(await canvas.evaluate(c=>c.dataset.pitchMin))+ (g0.max-g0.min)/2;const pos=(sec,m)=>({x:r0.x+(48+(sec-g0.start)/g0.span*(g0.w-56))*r0.width/g0.w,y:r0.y+(g0.bottom-(m-g0.min)/(g0.max-g0.min)*(g0.bottom-g0.top))*r0.height/g0.h});await panel.locator('[data-plan-tool=create]').click();const pa=pos(1,midi),pb=pos(1.5,midi);await page.mouse.move(pa.x,pa.y);await page.mouse.down();await page.mouse.move(pb.x,pb.y,{steps:8});await page.mouse.up();assert.equal(await canvas.getAttribute('data-plan-creation'),'committed');assert.equal(await canvas.getAttribute('data-plan-notes'),'2');await panel.locator('[data-plan-history=undo]').click();assert.equal(await canvas.getAttribute('data-plan-notes'),'1');await panel.locator('[data-plan-history=redo]').click();assert.equal(await canvas.getAttribute('data-plan-notes'),'2');
 await d.locator('[data-render]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready'&&document.querySelector('.jwoo-vocal-dialog')?.dataset.desktopSettings==='closed',{},{timeout:600000});
 const renders=await observedResponses(page,'/render'),analyses=await observedResponses(page,'/analyze');assert.equal(renders.length,before.render+1);assert.equal(analyses.length,before.analysis+1);const source=renders.at(-1),obs=analyses.at(-1).json,plan=calls.filter(r=>r.url().endsWith('/render')).at(-1).request().postDataJSON().plan;
 assert.equal(obs.sourceSha256,source.hash);const mapping=mapAnalysisToScore(obs,plan);assert.equal(mapping.notes.length,2);assert.ok(mapping.notes.every(n=>Number.isFinite(n.centerCents)));assert.equal(plan.notes[1].lyric,'아');assert.ok(source.bytes>44);console.log('PASS_DESKTOP_NATIVE_NOTE_CREATE actualPointer=true undoRedo=true nativeRendered=true twoNotes=true sourceAnalysisExact=true humanListening=false');
 await panel.locator('[data-desktop-view-fit]').click();await page.waitForFunction(()=>{const c=document.querySelector('[data-analysis-canvas]');return Math.abs(c.clientHeight-Number(c.dataset.logicalHeight))<=2;});
 async function point(sec,midi){const g=await canvas.evaluate(c=>({w:Math.max(280,c.clientWidth),h:Number(c.dataset.logicalHeight),top:Number(c.dataset.pitchTop),bottom:Number(c.dataset.pitchBottom),min:Number(c.dataset.pitchMin),max:Number(c.dataset.pitchMax),start:Number(c.dataset.viewStart),span:Number(c.dataset.viewSpan)})),b=await canvas.boundingBox();assert.ok(b&&midi>=g.min&&midi<=g.max,JSON.stringify({g,midi}));return {x:b.x+(48+(sec-g.start)/g.span*(g.w-56))*b.width/g.w,y:b.y+(g.bottom-(midi-g.min)/(g.max-g.min)*(g.bottom-g.top))*b.height/g.h};}
 const first=mapping.notes[0],second=mapping.notes[1],center=n=>(n.scoreStart+n.scoreEnd)/2,mid=n=>n.centerCents/100;
 // First note already selected on fresh analysis. Toggle the second via real pointer.
 const one=await point(center(first),mid(first));await page.mouse.click(one.x,one.y);const two=await point(center(second),mid(second));await page.keyboard.down('Shift');await page.mouse.click(two.x,two.y);await page.keyboard.up('Shift');assert.equal(await panel.locator('[data-desktop-selection-count]').getAttribute('data-count'),'2');
 mark('native-group-pitch');const p0=await point(center(first),mid(first)),p1=await point(center(first),mid(first)+1);await page.mouse.move(p0.x,p0.y);await page.mouse.down();await page.mouse.move(p1.x,p1.y,{steps:8});await page.mouse.up();assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit');
 await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState),{},{timeout:150000});assert.equal(await pitch.getAttribute('data-tuning-state'),'ready',await pitch.locator('[data-tuning-status]').textContent());assert.equal(await pitch.getAttribute('data-tuning-edits'),'2');const tuned=await observedResponses(page,'/tune');assert.equal(tuned.length,before.tune+1);assert.notEqual(tuned.at(-1).hash,source.hash);assert.equal((await observedResponses(page,'/analyze')).at(-1).json.sourceSha256,tuned.at(-1).hash);
 mark('native-group-timing');const m0=await point(center(first),mid(first)+1),m1=await point(center(first)-.1,mid(first)+1);await page.mouse.move(m0.x,m0.y);await page.mouse.down();await page.mouse.move(m1.x,m1.y,{steps:8});await page.mouse.up();assert.equal(await canvas.getAttribute('data-smart-gesture'),'group-timing-commit');
 await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-timing-panel]')?.dataset.timingState),{},{timeout:150000});assert.equal(await tp.getAttribute('data-timing-state'),'ready',await tp.locator('[data-timing-status]').textContent());const outputs=await observedResponses(page,'/timing');assert.equal(outputs.length,before.timing+1);const out=outputs.at(-1),meta=await page.evaluate(()=>window.__jwooTimingObservation.records.at(-1));assert.equal(meta.segments.length,2);assert.equal(meta.sourceSha256,tuned.at(-1).hash);for(const s of meta.segments)assert.ok(Math.abs((s.at-s.start)/obs.rate+.1)<=.015);assert.notEqual(out.hash,tuned.at(-1).hash);assert.equal(await tp.getAttribute('data-timing-sha'),out.hash);assert.equal((await observedResponses(page,'/analyze')).at(-1).json.sourceSha256,out.hash);
 assert.equal(await panel.locator('[data-desktop-selection-count]').getAttribute('data-count'),'2');assert.deepEqual(errors,[]);await d.locator('[data-close]').click();console.log('PASS_DESKTOP_NATIVE_GROUP actualNative=true twoSelected=true pitchEdits=2 timingEdits=2 oneRequestEach=true exactSource=true actualPointer=true humanListening=false');
}
export async function verifyRestartedArchive(page,mark,application,root,proof){
 mark('native-archive-restart');await page.locator('#file-input').setInputFiles({name:'archive-restart.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:proof.fixture});await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();const d=page.locator('.jwoo-vocal-dialog');await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'),{},{timeout:30000});
 const calls=[],collect=r=>{if(r.request().method()==='POST'&&/\/(render|analyze|tune|timing)$/.test(r.url()))calls.push(r.url());};page.on('response',collect);
 try{await d.locator('[data-workspace-nav=project]').click();assert.equal(await d.getAttribute('data-protected-audio-count'),'0');await d.locator('[data-archive-checkpoint=load]').click();await page.waitForFunction(()=>document.querySelector('[data-archive-checkpoint-status]')?.textContent.includes('복원 완료'),{},{timeout:30000});assert.equal(await d.getAttribute('data-protected-audio-count'),'1');const row=d.locator('[data-desktop-archive] [data-archive-id]').filter({has:page.locator('[data-archive-action=edited]')});assert.equal(await row.count(),1);
 for(const [action,sha] of [['source',proof.sourceHash],['edited',proof.editedHash]])await nativeSave(application,row.locator('[data-archive-action='+action+']'),path.join(root,'native-restart-'+action+'.wav'),b=>{assert.equal(digest(b),sha);return true;});assert.equal(calls.length,0);assert.equal(await d.locator('[data-logic]').isDisabled(),true);await d.locator('[data-close]').click();console.log('PASS_DESKTOP_NATIVE_ARCHIVE_RESTART actualPackaged=true processRestart=true sameProfile=true sourceExact=true editedExact=true staleOnly=true noRerender=true');}finally{page.off('response',collect);}
}
