// Actual native pitch + timing requests, browser pointer gestures and playback scheduling.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {initialSegments} from '../src/vocal-timing.js';
import {readPcmWav,encodePcm16,alignedVocal} from '../src/vocal-workflow.js';
import {unpackSession} from '../src/vocal-session.js';
import JSZip from 'jszip';
import {mapAnalysisToScore,midiFromHz} from '../src/vocal-analysis.js';
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function verifyRealTimingBrowser({host,key,origin}){
 const site='http://127.0.0.1:4173',local='http://127.0.0.1:19470';
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<80;i++){try{if((await fetch(site)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],calls=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const cors={'access-control-allow-origin':site,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'X-JWOO-Analysis-Cache, X-JWOO-Timing-Hits, X-JWOO-Timing-Misses'};
  await page.route(local+'/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(!['/health','/voices','/render','/analyze','/tune','/timing','/catalog','/install/status'].includes(p))return route.fulfill({status:404,headers:cors});
   if(p!=='/health')assert.equal(req.headers().authorization,'Bearer '+key);
   const headers={Origin:origin,Authorization:'Bearer '+key};
   if(req.headers()['content-type'])headers['Content-Type']=req.headers()['content-type'];
   const body=req.method()==='POST'?req.postDataBuffer():null;
   const reply=await fetch(host+p,{method:req.method(),headers,...(body?{body}:{}),signal:AbortSignal.timeout(600000)}),bytes=Buffer.from(await reply.arrayBuffer());
   if(p==='/render'&&reply.ok){const pcm=readPcmWav(bytes);calls.push({p,plan:JSON.parse(body.toString()).plan,modelId:JSON.parse(body.toString()).modelId,bytes,sha:digest(bytes),rate:pcm.rate,frames:pcm.frames,seconds:pcm.seconds});}
   if(p==='/analyze'&&reply.ok)calls.push({p,sha:digest(body),obs:JSON.parse(bytes.toString())});
   if(p==='/tune'||p==='/timing'){const n=body.readUInt32LE(0);calls.push({p,status:reply.status,meta:JSON.parse(body.subarray(4,4+n).toString()),bytes,input:digest(body.subarray(4+n)),sha:digest(bytes),hits:Number(reply.headers.get('X-JWOO-Timing-Hits')),misses:Number(reply.headers.get('X-JWOO-Timing-Misses'))});}
   const extra={};for(const k of ['X-JWOO-Analysis-Cache','X-JWOO-Timing-Hits','X-JWOO-Timing-Misses'])if(reply.headers.has(k))extra[k]=reply.headers.get(k);
   return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')||'application/json',...extra},body:bytes});
  });
  await page.goto(site,{waitUntil:'domcontentloaded'});
  const fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
  await page.locator('#file-input').setInputFiles({name:'timing-fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
  await page.locator('.jwoo-vocal-launch').click();
  const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]'),t=d.locator('[data-tuning-panel]'),tp=d.locator('[data-timing-panel]'),canvas=tp.locator('[data-timing-canvas]');
  await d.getByText('고급 · 수동 연결',{exact:true}).click();await d.locator('[data-token]').fill(key);await d.locator('[data-connect]').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 2종'));
  const act=id=>tp.locator('[data-timing-action="'+id+'"]');
  const waitTime=async()=>{await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-timing-panel]')?.dataset.timingState),{},{timeout:150000});assert.equal(await tp.getAttribute('data-timing-state'),'ready',await tp.locator('[data-timing-status]').textContent());const last=calls.filter(c=>c.p==='/timing').at(-1);assert.equal(last.status,200);assert.equal(await tp.getAttribute('data-timing-sha'),last.sha);return last;};
  const field=async(name,value)=>{await t.locator('[data-tuning-field="'+name+'"]').evaluate((x,v)=>{x.value=String(v);x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));},value);await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState),{},{timeout:150000});assert.equal(await t.getAttribute('data-tuning-state'),'ready');return calls.filter(c=>c.p==='/tune').at(-1);};
  const schedules=[],workspaceResults=[],sessionResults=[];
  for(const gender of ['여성','남성']){
   await d.locator('[data-gender]').selectOption(gender);await d.locator('[data-render]').click();await d.locator('[data-download]').waitFor({state:'visible',timeout:600000});
   const rendered=calls.filter(c=>c.p==='/render').at(-1),base=initialSegments(rendered.plan,rendered.rate,rendered.frames);assert.equal(base.length,1);
   await panel.locator('[data-analysis-run]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:150000});assert.ok(await tp.isVisible());
   await act('split').click();const split=await waitTime();assert.equal(split.meta.segments.length,2);assert.equal(split.sha,rendered.sha);
   await act('merge').click();const joined=await waitTime();assert.equal(joined.meta.segments.length,1);assert.equal(joined.sha,rendered.sha);
   const p=await field('gain',-6);assert.equal(p.input,rendered.sha);
   assert.equal(await act('save').isEnabled(),false);
   async function point(s){await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox(),w=Math.max(280,await canvas.evaluate(c=>c.clientWidth));assert.ok(box);return {x:box.x+(48+s/rendered.seconds*(w-56))*box.width/w,y:box.y+95*box.height/156,px:((w-56)/rendered.seconds)*box.width/w};}
   const s=base[0],mid=(s.at+s.length/2)/rendered.rate,point1=await point(mid);
   await page.mouse.move(point1.x,point1.y);await page.mouse.down();await page.mouse.move(point1.x-.1*point1.px,point1.y,{steps:8});await page.mouse.up();
   const moved=await waitTime();assert.equal(moved.input,p.sha);assert.ok(Math.abs(moved.meta.segments[0].at/rendered.rate-(s.at/rendered.rate-.1))<=.02);
   const edge=(moved.meta.segments[0].at+moved.meta.segments[0].length)/rendered.rate,point2=await point(edge);
   await page.mouse.move(point2.x,point2.y);await page.mouse.down();await page.mouse.move(point2.x+.1*point2.px,point2.y,{steps:8});await page.mouse.up();
   const resized=await waitTime();assert.equal(resized.misses,1);assert.ok(Math.abs(resized.meta.segments[0].length/rendered.rate-(s.length/rendered.rate+.1))<=.02);
   await act('undo').click();assert.equal((await waitTime()).sha,moved.sha);
   await act('redo').click();const repeated=await waitTime();assert.equal(repeated.sha,resized.sha);assert.equal(repeated.hits,1);assert.equal(repeated.misses,0);
   // AudioContext play scheduling is tested in hosted headless Chromium;
   // this does not measure loudspeaker onset or listening quality.
   await act('original').click();await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='original');
   assert.equal(await tp.getAttribute('data-timing-loop'),'true');await act('stop').click();
   await act('tuned').click();await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited');
   assert.equal(await tp.getAttribute('data-timing-loop'),'true');await act('stop').click();
   await act('tuned').click();await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited');
   const schedule=Number(await tp.getAttribute('data-timing-schedule-ms'));assert.ok(Number.isFinite(schedule)&&schedule<200,JSON.stringify({schedule}));schedules.push(schedule);await act('stop').click();
   const downloaded=page.waitForEvent('download',{timeout:30000});await act('save').click();const dl=await downloaded;assert.equal(digest(await readFile(await dl.path())),resized.sha);
   const p2=await field('gain',-8);assert.notEqual(p.sha,p2.sha);assert.equal(await act('save').isEnabled(),false);await act('apply').click();const updated=await waitTime();assert.equal(updated.input,p2.sha);assert.notEqual(updated.sha,resized.sha);
   await act('reset').click();assert.equal((await waitTime()).sha,p2.sha);
   if(process.env.JWOO_STAGE54_WORKSPACE==='1'){
    const main=panel.locator('[data-analysis-canvas]'),action=id=>panel.locator('[data-studio-action="'+id+'"]');
    assert.ok(await panel.locator('.vw-studio-inspector').isVisible());
    await action('focus').click();assert.equal(await action('focus').getAttribute('aria-pressed'),'true');
    await action('focus').click();assert.equal(await action('focus').getAttribute('aria-pressed'),'false');
    await panel.getByLabel('실제 음원 보기 범위').selectOption('1');assert.equal(await tp.getByLabel('시간 편집 보기 범위').inputValue(),'1');
    await tp.getByLabel('시간 편집 보기 시작').evaluate(x=>{x.value='.25';x.dispatchEvent(new Event('input',{bubbles:true}));});
    assert.ok(Math.abs(Number(await panel.getByLabel('실제 음원 보기 시작 시간').inputValue())-.25)<.02);
    await panel.getByLabel('실제 음원 보기 범위').selectOption('0');
    await panel.locator('[data-studio-layer=original]').uncheck();assert.equal(await panel.locator('[data-studio-layer=original]').isChecked(),false);await panel.locator('[data-studio-layer=original]').check();
    await panel.focus();await page.keyboard.press('1');assert.equal(await t.getAttribute('data-tuning-mode'),'smart');
    const obs=calls.find(c=>c.p==='/analyze'&&c.sha===rendered.sha).obs,map=mapAnalysisToScore(obs,rendered.plan),n=map.notes[0];
    let lo=n.tone,hi=n.tone;for(const f of obs.frames)if(f[0]){const m=midiFromHz(f[0]);lo=Math.min(lo,m);hi=Math.max(hi,m);}
    let min=Math.max(0,Math.floor(lo)-3),max=Math.min(127,Math.ceil(hi)+3);if(max-min<12){min=Math.max(0,min-3);max=Math.min(127,max+3);}
    async function pitchPoint(sec,m){await main.scrollIntoViewIfNeeded();const b=await main.boundingBox(),w=Math.max(280,await main.evaluate(c=>c.clientWidth));assert.ok(b);return {x:b.x+(48+sec/map.duration*(w-56))*b.width/w,y:b.y+(238-(m-min)/(max-min)*216)*b.height/320,px:(w-56)/map.duration*b.width/w,dy:216/(max-min)*b.height/320};}
    const p0=await pitchPoint((n.scoreStart+n.scoreEnd)/2,n.centerCents/100),beforePitch=calls.filter(c=>c.p==='/tune').length;
    await page.mouse.move(p0.x,p0.y);await page.mouse.down();await page.mouse.move(p0.x,p0.y-p0.dy*.5,{steps:8});await page.mouse.up();
    await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState),{},{timeout:150000});
    assert.equal(await t.getAttribute('data-tuning-state'),'ready');const pc=calls.filter(c=>c.p==='/tune').at(-1);
    assert.equal(calls.filter(c=>c.p==='/tune').length,beforePitch+1);assert.ok(Math.abs(pc.meta.edits[0].edit.center-50)<=10);
    const p1=await pitchPoint((n.scoreStart+n.scoreEnd)/2,n.centerCents/100+pc.meta.edits[0].edit.center/100),beforeTime=calls.filter(c=>c.p==='/timing').length;
    await page.mouse.move(p1.x,p1.y);await page.mouse.down();await page.mouse.move(p1.x-.08*p1.px,p1.y,{steps:8});await page.mouse.up();
    const smartMove=await waitTime();assert.equal(calls.filter(c=>c.p==='/timing').length,beforeTime+1);assert.equal(smartMove.input,pc.sha);assert.ok(Math.abs(smartMove.meta.segments[0].at/rendered.rate-(n.scoreStart-.08))<=.02);
    const pe=await pitchPoint(n.scoreEnd-.005,n.centerCents/100+pc.meta.edits[0].edit.center/100);
    await page.mouse.move(pe.x,pe.y);await page.mouse.down();await page.mouse.move(pe.x+.06*pe.px,pe.y,{steps:8});await page.mouse.up();
    const smartResize=await waitTime();assert.ok(Math.abs(smartResize.meta.segments[0].length/rendered.rate-(n.scoreEnd-n.scoreStart+.06))<=.02);
    assert.equal(await panel.getAttribute('data-studio-final'),'true');assert.ok(calls.some(c=>c.p==='/analyze'&&c.sha===smartResize.sha&&c.obs.sourceSha256===smartResize.sha));
    await action('loop-note').click();await action('play-latest').click();await page.waitForFunction(()=>document.querySelector('[data-timing-panel]')?.dataset.timingPlaying==='edited');
    const atStart=Number(await panel.getAttribute('data-studio-position'));await page.waitForFunction(v=>Math.abs(Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)-v)>.025,atStart,{timeout:5000});
    const heads=panel.locator('.vw-studio-playhead');assert.equal(await heads.count(),2);assert.ok(await heads.nth(0).isVisible());assert.ok(await heads.nth(1).isVisible());const [headA,headB]=await heads.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}));assert.ok(Math.abs(headA.x-headB.x)<4,JSON.stringify({headA,headB}));
    await action('stop').click();assert.equal(await tp.getAttribute('data-timing-playing'),null);
    await panel.locator('[data-studio-seek]').evaluate(x=>{x.value='.3';x.dispatchEvent(new Event('input',{bubbles:true}));});assert.ok(Math.abs(Number(await panel.getAttribute('data-studio-position'))-.3)<.011);
    await page.setViewportSize({width:760,height:1000});await panel.locator('.vw-studio-inspector').scrollIntoViewIfNeeded();
    const graphBox=await panel.locator('.vw-studio-plot').boundingBox(),inspectorBox=await panel.locator('.vw-studio-inspector').boundingBox();
    assert.ok(inspectorBox.y>=graphBox.y+graphBox.height-2,'responsive inspector stacking');await page.setViewportSize({width:1440,height:1000});
    workspaceResults.push({gender,smartPitch:true,smartMove:true,smartResize:true,actualFinalF0:true,sharedView:true,syncedPlayheads:true,inspector:true,focus:true,layers:true,seek:true,responsive:true});
   }
   if(process.env.JWOO_STAGE54_SESSION==='1'){
    const project=d.locator('.vocal-project-panel');
    const latest=calls.filter(c=>c.p==='/timing').at(-1);assert.equal(await tp.getAttribute('data-timing-sha'),latest.sha);
    const download=async locator=>{const event=page.waitForEvent('download',{timeout:120000});await locator.click();const file=await event;return {bytes:await readFile(await file.path()),name:file.suggestedFilename()};};
    const final=await download(d.locator('[data-download]'));assert.equal(digest(final.bytes),latest.sha);
    const logic=await JSZip.loadAsync((await download(d.locator('[data-logic]'))).bytes),manifest=JSON.parse(await logic.file('03-Timeline.json').async('string')),aligned=await logic.file('01-Vocal-from-score-start.wav').async('uint8array');
    assert.equal(manifest.revision.outputSha256,latest.sha);assert.equal(manifest.revision.sourceSha256,rendered.sha);assert.equal(digest(aligned),digest(alignedVocal(latest.bytes,rendered.plan).wav));assert.ok(logic.file('02-Tempo-map.mid'));
    if(gender==='여성'){
     const backing=encodePcm16({rate:22050,channels:2,frames:22050*4,sample:(i,c)=>.04*Math.sin(2*Math.PI*(c?330:220)*i/22050)});
     await d.locator('[data-backing]').setInputFiles({name:'backing.wav',mimeType:'audio/wav',buffer:Buffer.from(backing)});await page.waitForFunction(()=>document.querySelector('[data-backing-info]')?.textContent.includes('backing.wav'));await d.locator('[data-backing-confirm]').check();
     await d.locator('[data-ens-add]').click();await d.locator('[data-ens-add]').click();
     const track=await d.locator('[data-ens-track]').evaluateAll((rows,id)=>rows.find(r=>r.querySelector('[data-ens-field=modelId]')?.value===id)?.dataset.ensTrack,rendered.modelId);
     assert.ok(track);await d.locator('[data-ens-use-edited="'+track+'"]').click();assert.match(await d.locator('[data-ens-status]').textContent(),/튜닝 음원 연결 완료/);
     await d.locator('[data-ens-render]').click();await page.waitForFunction(()=>document.querySelector('[data-ens-status]')?.textContent.includes('2트랙 생성 완료'),{},{timeout:600000});
     const z=await JSZip.loadAsync((await download(d.locator('[data-ens-export]'))).bytes),m=JSON.parse(await z.file('03-Ensemble.json').async('string')),row=m.tracks.find(t=>t.id===track);
     const dry=await z.file(row.stem).async('uint8array'),back=await z.file('stems/00-Backing.wav').async('uint8array'),mix=await z.file('00-Ensemble-mix.wav').async('uint8array');
     assert.equal(readPcmWav(dry).frames,readPcmWav(mix).frames);assert.equal(readPcmWav(back).frames,readPcmWav(mix).frames);assert.equal(m.audio.backing.file,'stems/00-Backing.wav');
     const a=readPcmWav(latest.bytes),b=readPcmWav(dry);assert.equal(a.rate,b.rate);for(let i=0;i<a.frames;i+=37)assert.equal(a.sample(i),b.sample(i+m.audio.offsetFrames));
    }
    const pkg=await download(project.locator('[data-save-session]'));assert.ok(pkg.name.endsWith('.jwoo'));const decoded=await unpackSession(new Blob([pkg.bytes]));assert.equal(digest(decoded.assets['single-source']),rendered.sha);assert.equal(digest(decoded.assets['single-timing']),latest.sha);
    assert.ok(decoded.state.single.pitch.history.past.length>0);assert.ok(decoded.state.single.timing.history.past.length>0);assert.equal(decoded.state.ensemble.length,2);
    // Corrupt payload: restore must be blocked before any score or audio change.
    const damaged=Buffer.from(pkg.bytes);damaged[damaged.length-1]^=1;
    await project.locator('[data-load-project]').setInputFiles({name:'damaged.jwoo',mimeType:'application/octet-stream',buffer:damaged});
    await page.waitForFunction(()=>document.querySelector('[data-project-status]')?.textContent.includes('복원 차단'));
    assert.equal(await project.locator('[data-project-restore]').isVisible(),false);assert.equal(await tp.getAttribute('data-timing-sha'),latest.sha);
    const beforeCalls=calls.length;
    // New browser document, no in-memory audio or DSP cache in the UI.
    await d.locator('[data-close]').click();await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#file-input').setInputFiles({name:'timing-fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
    await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
    await page.locator('.jwoo-vocal-launch').click();await d.getByText('고급 · 수동 연결',{exact:true}).click();await d.locator('[data-token]').fill(key);await d.locator('[data-connect]').click();
    await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 2종'));
    const load=project.locator('[data-load-project]');
     // Native connection can report voices before the asynchronous managed-library refresh unlocks project controls. A real user cannot choose a file while the input is disabled; setInputFiles alone does not enforce that gate.
     await page.waitForFunction(()=>{const input=document.querySelector('[data-load-project]');return input&&!input.disabled&&document.querySelector('[data-engine]')?.textContent==='로컬 엔진 감지됨';},{},{timeout:60000});
     assert.ok(await load.isEnabled(),'Project input must be enabled before selecting a file');
     await load.setInputFiles({name:pkg.name,mimeType:'application/octet-stream',buffer:pkg.bytes});
     try{await page.waitForFunction(()=>/복원 준비:|복원 차단/.test(document.querySelector('[data-project-status]')?.textContent||''),{},{timeout:60000});}catch(e){console.error('JWOO54_SESSION_PREPARE_DIAGNOSTIC '+JSON.stringify({project:await project.locator('[data-project-status]').textContent(),library:await d.locator('[data-library-status]').textContent(),inputEnabled:await load.isEnabled(),restoreVisible:await project.locator('[data-project-restore]').isVisible(),pageErrors:errors}));throw e;}
     const preparation=await project.locator('[data-project-status]').textContent();assert.match(preparation,/^복원 준비:/,'Valid session rejected: '+preparation);
     await project.locator('[data-project-restore]').waitFor({state:'visible',timeout:60000});await project.locator('[data-project-restore]').click();
    await page.waitForFunction(()=>/음원 프로젝트 복원 완료|복원 실패/.test(document.querySelector('[data-project-status]')?.textContent||''),{},{timeout:60000});
     const restoration=await project.locator('[data-project-status]').textContent();assert.match(restoration,/^음원 프로젝트 복원 완료/,'Valid session restore failed: '+restoration);
    assert.equal(calls.length,beforeCalls);assert.equal(await tp.getAttribute('data-timing-sha'),latest.sha);assert.equal(digest((await download(d.locator('[data-download]'))).bytes),latest.sha);
    assert.ok(await act('undo').isEnabled());assert.ok(await t.locator('[data-tuning-action=undo]').isEnabled());await act('undo').click();await waitTime();await act('redo').click();assert.equal((await waitTime()).sha,latest.sha);
    assert.ok(await d.locator('[data-ens-export]').isEnabled());assert.ok(await d.locator('[data-backing-confirm]').isChecked());const z2=await JSZip.loadAsync((await download(d.locator('[data-ens-export]'))).bytes);assert.ok(z2.file('stems/00-Backing.wav'));assert.equal(calls.filter(c=>c.p==='/render').length,gender==='여성'?2:3);
    sessionResults.push({gender,sourceExact:true,finalExact:true,historyRestored:true,noRenderOnRestore:true,corruptionBlocked:true,logicAligned:true,ensembleRestored:true,backingRestored:true});
   }
   await d.locator('[data-register]').selectOption('0');await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='empty');assert.equal(await tp.isVisible(),false);assert.equal(await act('save').isEnabled(),false);await d.locator('[data-register]').selectOption('auto');
  }
  assert.equal(calls.filter(c=>c.p==='/render').length,process.env.JWOO_STAGE54_SESSION==='1'?3:2);assert.ok(calls.filter(c=>c.p==='/timing').every(c=>c.status===200&&c.meta.sourceSha256===c.input));assert.deepEqual(errors,[]);
  if(process.env.JWOO_STAGE54_WORKSPACE==='1'){assert.equal(workspaceResults.length,2);console.log('PASS_JWOO54_WORKSPACE_BROWSER '+JSON.stringify(workspaceResults));}
  if(process.env.JWOO_STAGE54_SESSION==='1'){assert.equal(sessionResults.length,2);console.log('PASS_JWOO54_SESSION_BROWSER '+JSON.stringify(sessionResults));}
  console.log('PASS_JWOO54_TIMING_BROWSER '+JSON.stringify({actualNative:true,male:true,female:true,move:true,resize:true,splitMerge:true,undoRedo:true,hybrid:true,loop:true,download:true,staleBlocked:true,renderCount:calls.filter(c=>c.p==='/render').length,timingCount:calls.filter(c=>c.p==='/timing').length,warmScheduleMs:schedules,acousticLatency:'NOT_MEASURED'}));
 }finally{await browser?.close();server.kill('SIGTERM');}
}
