// Current menu-based workspace, synthetic loopback transport (not real AI singing).
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
const url='http://127.0.0.1:4173/',local='http://127.0.0.1:19470';
const server=spawn('node',['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
let browser;
const voice={id:'fixture-female',label:'Synthetic test only',gender:'여성',credit:'Test fixture',termsUrl:'https://example.invalid/',expressions:[]};
const xml='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Vocal</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>1</duration><type>quarter</type></note><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><text>빛</text></lyric></note><note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><text>나</text></lyric></note></measure></part></score-partwise>';
function fixtureWav(){
 const rate=8000,len=rate*2*2,b=Buffer.alloc(44+len);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(len,40);
 for(let i=4000;i<8000;i++)b.writeInt16LE(Math.round(1000*Math.sin(i*.2)),44+i*2);
 return b;
}
try{
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));
 let discovery=true;
 const cors={'access-control-allow-origin':'http://127.0.0.1:4173','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
 await page.route(local+'/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(p==='/health')return route.fulfill({json:{engine:'jwoo-vocal',version:1,pairing:true},headers:cors});
  if(p==='/voices'){assert.equal(req.headers().authorization,'Bearer '+ 'x'.repeat(32));return route.fulfill({status:discovery?200:503,json:{voices:[voice]},headers:cors});}
  if(p==='/render'){requests.push(req.postDataJSON());return route.fulfill({status:200,contentType:'audio/wav',body:fixtureWav(),headers:cors});}
  return route.fulfill({status:404,headers:cors});
 });
 await page.goto(url,{waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles({name:'vocal-stage1.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:Buffer.from(xml)});
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
 const revision=await page.locator('#score-container').getAttribute('data-render-revision');
 await page.locator('.jwoo-vocal-launch').click();
 const dialog=page.locator('.jwoo-vocal-dialog');await dialog.waitFor();
 assert.equal(await dialog.locator('[data-render]').isDisabled(),true);
 await dialog.locator('summary').click();await dialog.locator('[data-token]').fill('x'.repeat(32));await dialog.locator('[data-connect]').click();
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await dialog.locator('[data-gender]').selectOption('남성');assert.equal(await dialog.locator('[data-render]').isDisabled(),true);
 await dialog.locator('[data-gender]').selectOption('여성');assert.equal(await dialog.locator('[data-render]').isEnabled(),true);
 await dialog.locator('[data-render]').click();
 await dialog.locator('[data-download]').waitFor({state:'visible'});
 assert.equal(requests.length,1);assert.deepEqual(requests[0].plan.notes.map(n=>[n.position,n.tone,n.lyric]),[[480,60,'빛'],[1440,64,'나']]);
 assert.equal(requests[0].plan.duration,1920);
 const downloaded=page.waitForEvent('download');await dialog.locator('[data-download]').click();assert.equal((await downloaded).suggestedFilename(),'J-WOO-vocal-guide.wav');
 discovery=false;await dialog.locator('[data-connect]').click();await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('연결 실패'));
 assert.equal(await dialog.locator('[data-render]').isDisabled(),true);assert.equal(await dialog.locator('[data-download]').isVisible(),false);
 await dialog.locator('[data-close]').click();assert.equal(await page.locator('#score-container').getAttribute('data-render-revision'),revision);
 assert.deepEqual(errors,[]);
 console.log('PASS_VOCAL_BROWSER_SYNTHETIC_TRANSPORT: menu launch, missing-male block, score snapshot, WAV download, stale output invalidation; real singing NOT verified');
}finally{await browser?.close();server.kill('SIGTERM');}
