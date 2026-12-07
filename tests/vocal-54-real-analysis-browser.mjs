// Actual native loopback render and analyzer through a CI-only request relay.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
export async function verifyRealAnalysisBrowser({host,key,origin}){
 const site='http://127.0.0.1:4173',local='http://127.0.0.1:19470',fixture=await readFile(new URL('./fixtures/J-WOO-5.3-device-fixture.musicxml',import.meta.url));
 const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<80;i++){try{if((await fetch(site)).ok){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready);
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[],calls=[];page.on('pageerror',e=>errors.push(String(e)));
  const cors={'access-control-allow-origin':site,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'X-JWOO-Analysis-Cache'};
  await page.route(local+'/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(!['/health','/voices','/render','/analyze','/catalog','/install/status'].includes(p))return route.fulfill({status:404,headers:cors});
   if(p!=='/health')assert.equal(req.headers().authorization,'Bearer '+key);
   const headers={Origin:origin,Authorization:'Bearer '+key};
   if(req.headers()['content-type'])headers['Content-Type']=req.headers()['content-type'];
   const reply=await fetch(host+p,{method:req.method(),headers,...(req.method()==='POST'?{body:req.postDataBuffer()}:{}),signal:AbortSignal.timeout(600000)});
   if(p==='/render'||p==='/analyze')calls.push({p,status:reply.status,cache:reply.headers.get('X-JWOO-Analysis-Cache')});
   return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')||'application/json',...(reply.headers.has('X-JWOO-Analysis-Cache')?{'X-JWOO-Analysis-Cache':reply.headers.get('X-JWOO-Analysis-Cache')}:{})},body:Buffer.from(await reply.arrayBuffer())});
  });
  await page.goto(site,{waitUntil:'domcontentloaded'});
  await page.locator('#file-input').setInputFiles({name:'fixture.musicxml',mimeType:'application/vnd.recordare.musicxml+xml',buffer:fixture});
  await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
  await page.locator('.jwoo-vocal-launch').click();const d=page.locator('.jwoo-vocal-dialog'),panel=d.locator('[data-analysis-panel]');
  await d.getByText('고급 · 수동 연결',{exact:true}).click();await d.locator('[data-token]').fill(key);await d.locator('[data-connect]').click();
  await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 2종'));
  for(const gender of ['여성','남성']){
   await d.locator('[data-gender]').selectOption(gender);await d.locator('[data-render]').click();
   await d.locator('[data-download]').waitFor({state:'visible',timeout:600000});
   await panel.locator('[data-analysis-run]').click();
   await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:150000});
   assert.equal(await panel.getAttribute('data-analysis-mapped'),'1');assert.ok(Number(await panel.getAttribute('data-analysis-voiced'))>10);
   const detail=await panel.locator('[data-analysis-detail]').textContent();assert.match(detail,/MIDI/);assert.match(detail,gender==='여성'?/E4/:/E3/);
   const painted=await panel.locator('[data-analysis-canvas]').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<100&&d[i+1]>d[i]+20&&d[i+2]<150)n++;return n;});assert.ok(painted>30);
   await panel.locator('[data-analysis-run]').click();await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready'&&document.querySelector('[data-analysis-panel]')?.dataset.analysisCache==='hit',{},{timeout:150000});
   await panel.getByLabel('실제 음원 보기 범위').selectOption('1');
   assert.equal(await panel.locator('[data-analysis-canvas]').isVisible(),true);
   // Render settings changes invalidate observed audio, not just score UI.
   await d.locator('[data-register]').selectOption('0');await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='empty');
   assert.equal(await panel.locator('[data-analysis-canvas]').isVisible(),false);
   await d.locator('[data-register]').selectOption('auto');
  }
  assert.equal(calls.filter(c=>c.p==='/render').length,2);assert.equal(calls.filter(c=>c.p==='/analyze'&&c.cache==='hit').length,2);assert.deepEqual(errors,[]);
  console.log('PASS_JWOO54_REAL_BROWSER actualNativeRender=true actualWorldAnalysis=true nativeTransportRelay=true male=true female=true waveform=true scoreMapping=true cache=true invalidation=true');
 }finally{await browser?.close();server.kill('SIGTERM');}
}
