// Real native render/tuning through isolated CI-only browser request relay.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {mapAnalysisToScore,midiFromHz} from '../src/vocal-analysis.js';
const digest=b=>createHash('sha256').update(b).digest('hex');
const fixture='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Vocal</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction><sound tempo="120"/></direction><note><rest/><duration>4</duration><type>quarter</type></note><note><pitch><step>E</step><octave>4</octave></pitch><duration>8</duration><type>half</type><lyric number="1"><text>나</text></lyric></note><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><lyric number="1"><text>빛</text></lyric></note></measure><measure number="2"><note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><type>half</type><lyric number="1"><text>이</text></lyric></note><note><rest/><duration>8</duration><type>half</type></note></measure></part></score-partwise>';
export async function verifyRealTuningBrowser({host,key,origin}){
 const site='http://127.0.0.1:4173',local='http://127.0.0.1:19470';
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<80;i++){try{if((await fetch(site)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],calls=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const cors={'access-control-allow-origin':site,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'X-JWOO-Analysis-Cache'};
  await page.route(local+'/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(!['/health','/voices','/render','/analyze','/tune','/catalog','/install/status'].includes(p))return route.fulfill({status:404,headers:cors});
   if(p!=='/health')assert.equal(req.headers().authorization,'Bearer '+key);
   const headers={Origin:origin,Authorization:'Bearer '+key};
   if(req.headers()['content-type'])headers['Content-Type']=req.headers()['content-type'];
   const body=req.method()==='POST'?req.postDataBuffer():null;
   const reply=await fetch(host+p,{method:req.method(),headers,...(body?{body}:{}),signal:AbortSignal.timeout(600000)}),bytes=Buffer.from(await reply.arrayBuffer());
   if(p==='/render'&&reply.ok)calls.push({p,plan:JSON.parse(body.toString()).plan,sha:digest(bytes)});
   if(p==='/analyze'&&reply.ok)calls.push({p,obs:JSON.parse(bytes.toString()),input:digest(body)});
   if(p==='/tune'){const n=body.readUInt32LE(0);calls.push({p,status:reply.status,meta:JSON.parse(body.subarray(4,4+n).toString()),input:digest(body.subarray(4+n)),sha:digest(bytes)});}
   return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')||'application/json',...(reply.headers.has('X-JWOO-Analysis-Cache')?{'X-JWOO-Analysis-Cache':reply.headers.get('X-JWOO-Analysis-Cache')}:{})},body:bytes});
  });
  await page.goto(site,{waitUntil:'domcontentloaded'});
  await page.locator('#file-input').setInputFiles({name:'tune-fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:Buffer.from(fixture)});
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
  await page.locator('.jwoo-vocal-launch').click();const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]'),t=d.locator('[data-tuning-panel]'),canvas=panel.locator('[data-analysis-canvas]');
  await d.getByText('고급 · 수동 연결',{exact:true}).click();await d.locator('[data-token]').fill(key);await d.locator('[data-connect]').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 2종'));
  const waitTune=async()=>{
   await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-tuning-panel]')?.dataset.tuningState),{},{timeout:150000});
   assert.equal(await t.getAttribute('data-tuning-state'),'ready',await t.locator('[data-tuning-status]').textContent());
   const last=calls.filter(c=>c.p==='/tune').at(-1);assert.equal(last.status,200);assert.equal(await t.getAttribute('data-tuning-sha'),last.sha);return last;
  };
  const field=async(name,value)=>{await t.locator('[data-tuning-field="'+name+'"]').evaluate((x,v)=>{x.value=String(v);x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));},value);return waitTune();};
  for(const gender of ['여성','남성']){
   await d.locator('[data-gender]').selectOption(gender);await d.locator('[data-render]').click();await d.locator('[data-download]').waitFor({state:'visible',timeout:600000});
   const rendered=calls.filter(c=>c.p==='/render').at(-1);assert.equal(rendered.plan.notes.length,3);assert.equal(rendered.plan.notes[0].tone,gender==='여성'?64:52);
   await panel.locator('[data-analysis-run]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:150000});assert.equal(await panel.getAttribute('data-analysis-mapped'),'3');assert.ok(await t.isVisible());
   const obs=calls.filter(c=>c.p==='/analyze').at(-1).obs,map=mapAnalysisToScore(obs,rendered.plan);
   assert.equal(obs.sourceSha256,rendered.sha);
   let lo=127,hi=0;for(const n of map.notes){lo=Math.min(lo,n.tone);hi=Math.max(hi,n.tone);}for(const r of obs.frames)if(r[0]){const m=midiFromHz(r[0]);lo=Math.min(lo,m);hi=Math.max(hi,m);}
   let min=Math.max(0,Math.floor(lo)-3),max=Math.min(127,Math.ceil(hi)+3);if(max-min<12){min=Math.max(0,min-3);max=Math.min(127,max+3);}
   const span=Math.max(map.duration,map.scoreDuration);
   async function point(s,m){
    await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox();assert.ok(box);
    const width=Math.max(280,await canvas.evaluate(c=>c.clientWidth));
    return {x:box.x+(48+s/span*(width-56))*box.width/width,y:box.y+(238-(m-min)/(max-min)*216)*box.height/320,dy:216/(max-min)*box.height/320};
   }
   const mid=n=>(n.scoreStart+n.scoreEnd)/2;
   const p1=await point(mid(map.notes[1]),map.notes[1].centerCents/100);await page.keyboard.down('Control');await page.mouse.click(p1.x,p1.y);await page.keyboard.up('Control');
   assert.match(await t.locator('[data-tuning-selection]').textContent(),/2개/);
   const gain=await field('gain',-6);assert.equal(gain.meta.edits.length,2);assert.ok(gain.meta.edits.every(x=>x.edit.gain===-6));
   const p0=await point(mid(map.notes[0]),map.notes[0].centerCents/100);
   await page.mouse.move(p0.x,p0.y);await page.mouse.down();await page.mouse.move(p0.x,p0.y-p0.dy,{steps:8});await page.mouse.up();
   const shifted=await waitTune();assert.equal(shifted.meta.edits.length,2);assert.ok(shifted.meta.edits.every(x=>Math.abs(x.edit.center-100)<=10));assert.equal(shifted.input,rendered.sha);
   await t.locator('[data-tuning-action=undo]').click();assert.equal((await waitTune()).sha,gain.sha);
   await t.locator('[data-tuning-action=redo]').click();assert.equal((await waitTune()).sha,shifted.sha);
   await t.locator('[data-tuning-action=pen]').click();
   const n=map.notes[0],s0=n.scoreStart+.25*(n.scoreEnd-n.scoreStart),s1=n.scoreStart+.7*(n.scoreEnd-n.scoreStart);
   const hz0=obs.frames[Math.round(s0*100)][0],hz1=obs.frames[Math.round(s1*100)][0];assert.ok(hz0>0&&hz1>0);
   const a=await point(s0,midiFromHz(hz0)+.4),b=await point(s1,midiFromHz(hz1)+.7);
   await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:10});await page.mouse.up();
   const pen=await waitTune();assert.ok(pen.meta.edits[0].edit.curve.length>=2);assert.equal(pen.meta.edits[0].edit.center,0);assert.equal(pen.meta.edits[0].edit.gain,-6);
   // Parameter change path for formant, modulation and drift; actual DSP is
   // separately checked against numerical oracles on all native platforms.
   const form=await field('formant',1);assert.ok(form.meta.edits.every(x=>x.edit.formant===1));
   const mod=await field('modulation',70);assert.ok(mod.meta.edits.every(x=>x.edit.modulation===70));
   const drift=await field('drift',80);assert.ok(drift.meta.edits.every(x=>x.edit.drift===80));
   await t.locator('[data-tuning-action=original]').click();assert.equal(await t.locator('audio').getAttribute('data-version'),'original');
   await t.locator('[data-tuning-action=tuned]').click();assert.equal(await t.locator('audio').getAttribute('data-version'),'tuned');
   const downloadEvent=page.waitForEvent('download',{timeout:30000});await t.locator('[data-tuning-action=save]').click();const dl=await downloadEvent;assert.equal(digest(await readFile(await dl.path())),drift.sha);
   await t.locator('[data-tuning-action=reset-all]').click();assert.equal((await waitTune()).sha,rendered.sha);
   await t.locator('[data-tuning-action=undo]').click();assert.equal((await waitTune()).sha,drift.sha);
   await d.locator('[data-register]').selectOption('0');await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='empty');
   assert.equal(await t.isVisible(),false);assert.equal(await t.locator('[data-tuning-action=save]').isEnabled(),false);await d.locator('[data-register]').selectOption('auto');
  }
  assert.equal(calls.filter(c=>c.p==='/render').length,2);assert.ok(calls.filter(c=>c.p==='/tune').every(c=>c.status===200&&c.meta.sourceSha256===c.input));assert.deepEqual(errors,[]);
  console.log('PASS_JWOO54_TUNING_BROWSER actualNative=true male=true female=true mouseDrag=true multiselect=true pen=true parameters=true undoRedo=true download=true staleBlocked=true renderCount=2 tuningCount='+calls.filter(c=>c.p==='/tune').length);
 }finally{await browser?.close();server.kill('SIGTERM');}
}
