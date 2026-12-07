// Final 5.3 UI integration. Authenticated loopback is mocked; native rendering
// is separately verified by stage5-real-directing on the official models.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {encodePcm16,readPcmWav} from '../src/vocal-workflow.js';
import {secondsAt} from '../src/vocal-core.js';
const origin='http://127.0.0.1:4173',local='http://127.0.0.1:19470',fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
let browser;
try{
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(origin)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),requests=[],errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 const voices=['여성','남성'].map((gender,i)=>({id:'fixture-'+i,label:'Synthetic '+i,gender,credit:'Fixture only',termsUrl:'https://example.invalid/',noteEditVersion:1,expressions:['pitch','vibrato','dyn','phoneme-timing','pexp']}));
 const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
 await page.route(local+'/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(p==='/health')return route.fulfill({json:{engine:'jwoo-vocal',version:1,pairing:true,releaseVersion:'5.4'},headers:cors});
  assert.equal(req.headers().authorization,'Bearer '+'x'.repeat(32));
  if(p==='/voices')return route.fulfill({json:{voices},headers:cors});
  if(p==='/render'){const data=req.postDataJSON();requests.push(data);const frames=Math.round(secondsAt(data.plan,data.plan.duration)*8000);const wav=encodePcm16({rate:8000,channels:1,frames,sample:f=>f>=4000&&f<8000?.125:0});return route.fulfill({status:200,contentType:'audio/wav',body:Buffer.from(wav),headers:cors});}
  return route.fulfill({status:404,headers:cors});
 });
 const dialog=page.locator('.jwoo-vocal-dialog'),roll=dialog.locator('.vw-roll-view'),editor=dialog.locator('.vocal-note-editor').first(),project=dialog.locator('.vocal-project-panel');
 async function open(){await page.locator('#file-input').setInputFiles({name:'device.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));await page.locator('.jwoo-vocal-launch').click();await dialog.getByText('고급 · 수동 연결',{exact:true}).click();await dialog.locator('[data-token]').fill('x'.repeat(32));await dialog.locator('[data-connect]').click();await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 2종'));}
 async function render(){const before=requests.length;await dialog.locator('[data-render]').click();await dialog.locator('[data-download]').waitFor({state:'visible'});assert.equal(requests.length,before+1);return requests.at(-1);}
 await page.goto(origin,{waitUntil:'domcontentloaded'});assert.match(await page.title(),/J-WOO 5\.4$/);await open();
 await dialog.locator('[data-gender]').selectOption('여성');assert.equal(await dialog.locator('[data-register]').inputValue(),'auto');
 const female=await render();assert.equal(female.plan.notes[0].tone,64);
 await dialog.locator('[data-gender]').selectOption('남성');const male=await render();assert.equal(male.plan.notes[0].tone,52);
 await dialog.locator('[data-register]').selectOption('0');const original=await render();assert.equal(original.plan.notes[0].tone,64);
 await dialog.locator('[data-register]').selectOption('auto');
 await dialog.locator('[data-workspace-mode=advanced]').click();await dialog.locator('[data-workspace-nav=editor]').click();
 const note=roll.locator('[data-roll-note="0"]');await note.click();await roll.focus();await roll.press('ArrowUp');await roll.press('ArrowRight');await roll.press('Shift+ArrowRight');
 assert.equal(await dialog.locator('[data-download]').isVisible(),false);
 await dialog.locator('[data-roll-action=mode-point]').click();
 const svg=roll.locator('[data-roll-pitch-note="0"]'),hit=svg.locator('.vw-pitch-point-hit');await hit.scrollIntoViewIfNeeded();
 const b=await svg.boundingBox();assert.ok(b);await page.mouse.dblclick(b.x+b.width/2,b.y+b.height/2);
 assert.equal(await editor.locator('[data-note-point=cents]').count(),3);
 const initialCents=Number(await editor.locator('[data-note-point=cents]').nth(1).inputValue());assert.ok(Math.abs(initialCents)<=3,'point inserted at the zero-cent line');const expectedCents=initialCents+100;
 const h=svg.locator('[data-roll-pitch-point="1"]');await h.scrollIntoViewIfNeeded();const hb=await h.boundingBox();assert.ok(hb);
 await page.mouse.move(hb.x+hb.width/2,hb.y+hb.height/2);await page.mouse.down();await page.mouse.move(hb.x+hb.width/2,hb.y+hb.height/2-23,{steps:5});await page.mouse.up();
 assert.equal(Number(await editor.locator('[data-note-point=cents]').nth(1).inputValue()),expectedCents);
 const edited=await render(),n=edited.plan.notes[0];assert.deepEqual([n.tone,n.position,n.duration],[53,600,600]);assert.equal(n.edit.pitch[1].cents,expectedCents);
 const wavDownload=page.waitForEvent('download');await dialog.locator('[data-download]').click();const wav=await wavDownload;assert.equal(readPcmWav(new Uint8Array(await readFile(await wav.path()))).frames,16000);
 await project.locator('[data-project-title]').fill('5.3 acceptance');const pd=page.waitForEvent('download');await project.locator('[data-save-project]').click();const pf=await pd,savedBytes=await readFile(await pf.path()),saved=JSON.parse(savedBytes);
 assert.deepEqual(saved.tracks,[]);assert.deepEqual(saved.ensembleEdits,[]);assert.equal(saved.settings.register,'auto');assert.deepEqual(saved.singleEdits[0].edits[0].edit.geometry,{tone:1,position:120,duration:120});assert.equal(saved.singleEdits[0].edits[0].edit.pitch[1].cents,expectedCents);
 assert.match(saved.score.xml,/<step>E<\/step>/);assert.match(saved.score.xml,/<octave>4<\/octave>/);
 await page.reload();await open();await project.locator('[data-load-project]').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:savedBytes});await project.locator('[data-project-restore]').click();await page.waitForFunction(()=>/프로젝트 복원 완료|복원 실패|복원 차단/.test(document.querySelector('[data-project-status]')?.textContent||''));assert.match(await project.locator('[data-project-status]').textContent(),/프로젝트 복원 완료/);
 const restored=await render();assert.equal(restored.modelId,edited.modelId);assert.deepEqual(restored.plan,edited.plan);assert.equal(await dialog.locator('[data-register]').inputValue(),'auto');
 const ustxDownload=page.waitForEvent('download');await dialog.locator('[data-project]').click();const uf=await ustxDownload;const ustx=await readFile(await uf.path(),'utf8'),un=JSON.parse(ustx.split('\n').find(x=>x.startsWith('voice_parts: ')).slice(13))[0].notes[0];assert.deepEqual([un.tone,un.position,un.duration],[53,600,600]);assert.equal(un.pitch.data[1].y,expectedCents/10);
 assert.deepEqual(errors,[]);
 console.log('PASS_JWOO53_FINAL_BROWSER_INTEGRATION femaleE4=true maleE3=true original=true geometry=true pitchInsert=true pitchDrag=true staleBlocked=true projectRestore=true wav=true ustx=true syntheticTransport=true');
}finally{await browser?.close();server.kill('SIGTERM');}
