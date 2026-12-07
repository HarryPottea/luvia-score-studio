// Actual native pitch + timing requests, browser pointer gestures and playback scheduling.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {initialSegments} from '../src/vocal-timing.js';
import {readPcmWav} from '../src/vocal-workflow.js';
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
   if(p==='/render'&&reply.ok){const pcm=readPcmWav(bytes);calls.push({p,plan:JSON.parse(body.toString()).plan,sha:digest(bytes),rate:pcm.rate,frames:pcm.frames,seconds:pcm.seconds});}
   if(p==='/analyze'&&reply.ok)calls.push({p,sha:digest(body),obs:JSON.parse(bytes.toString())});
   if(p==='/tune'||p==='/timing'){const n=body.readUInt32LE(0);calls.push({p,status:reply.status,meta:JSON.parse(body.subarray(4,4+n).toString()),input:digest(body.subarray(4+n)),sha:digest(bytes),hits:Number(reply.headers.get('X-JWOO-Timing-Hits')),misses:Number(reply.headers.get('X-JWOO-Timing-Misses'))});}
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
  const schedules=[],workspaceResults=[];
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
    const heads=panel.locator('.vw-studio-playhead');assert.equal(await heads.count(),2);assert.ok(await heads.nth(0).isVisible());assert.ok(await heads.nth(1).isVisible());const headA=await heads.nth(0).boundingBox(),headB=await heads.nth(1).boundingBox();assert.ok(Math.abs(headA.x-headB.x)<4,JSON.stringify({headA,headB}));
    await action('stop').click();assert.equal(await tp.getAttribute('data-timing-playing'),null);
    await panel.locator('[data-studio-seek]').evaluate(x=>{x.value='.3';x.dispatchEvent(new Event('input',{bubbles:true}));});assert.ok(Math.abs(Number(await panel.getAttribute('data-studio-position'))-.3)<.011);
    await page.setViewportSize({width:760,height:1000});await panel.locator('.vw-studio-inspector').scrollIntoViewIfNeeded();
    const graphBox=await panel.locator('.vw-studio-plot').boundingBox(),inspectorBox=await panel.locator('.vw-studio-inspector').boundingBox();
    assert.ok(inspectorBox.y>=graphBox.y+graphBox.height-2,'responsive inspector stacking');await page.setViewportSize({width:1440,height:1000});
    workspaceResults.push({gender,smartPitch:true,smartMove:true,smartResize:true,actualFinalF0:true,sharedView:true,syncedPlayheads:true,inspector:true,focus:true,layers:true,seek:true,responsive:true});
   }
   await d.locator('[data-register]').selectOption('0');await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='empty');assert.equal(await tp.isVisible(),false);assert.equal(await act('save').isEnabled(),false);await d.locator('[data-register]').selectOption('auto');
  }
  assert.equal(calls.filter(c=>c.p==='/render').length,2);assert.ok(calls.filter(c=>c.p==='/timing').every(c=>c.status===200&&c.meta.sourceSha256===c.input));assert.deepEqual(errors,[]);
  if(process.env.JWOO_STAGE54_WORKSPACE==='1'){assert.equal(workspaceResults.length,2);console.log('PASS_JWOO54_WORKSPACE_BROWSER '+JSON.stringify(workspaceResults));}
  console.log('PASS_JWOO54_TIMING_BROWSER '+JSON.stringify({actualNative:true,male:true,female:true,move:true,resize:true,splitMerge:true,undoRedo:true,hybrid:true,loop:true,download:true,staleBlocked:true,renderCount:2,timingCount:calls.filter(c=>c.p==='/timing').length,warmScheduleMs:schedules,acousticLatency:'NOT_MEASURED'}));
 }finally{await browser?.close();server.kill('SIGTERM');}
}
