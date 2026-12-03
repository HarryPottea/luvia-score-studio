// Real HTTPS public J-WOO origin, real loopback bridge, synthetic empty model backend.
// Read-only navigation; no user account, no actual models, no pairing dialog.
// CDP changes the disposable browser's permission states; not an OS permission UX test.
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
if(process.env.CI!=='true')throw Error('disposable CI only');
const origin='https://j-woo.production-cew.com',port=19473,local='http://127.0.0.1:'+port,key=randomBytes(32).toString('hex');
const dir=await mkdtemp(path.join(tmpdir(),'jwoo-lna-poc-'));
const backend=http.createServer((req,res)=>{if(req.headers['x-api-key']!=='fixture-backend'){res.writeHead(401);res.end();return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/phonemizers'?[{type:'OpenUtau.Core.DiffSinger.DiffSingerKoreanPhonemizer'}]:[]));});
let child,browser;
try{
 await writeFile(path.join(dir,'models.json'),'{"voices":[]}');
 backend.listen(0,'127.0.0.1');await once(backend,'listening');
 child=spawn(process.execPath,[fileURLToPath(new URL('../vocal-engine/server.mjs',import.meta.url))],{env:{...process.env,JWOO_PORT:String(port),JWOO_ORIGIN:origin,JWOO_VOCAL_KEY:key,JWOO_MODELS:path.join(dir,'models.json'),JWOO_RENDERER:'',JWOO_PAIRING:'0',OPENUTAU_API_KEY:'fixture-backend',OPENUTAU_URL:'http://127.0.0.1:'+backend.address().port},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('bridge startup timeout')),5000);child.on('error',e=>{clearTimeout(t);reject(e);});child.once('exit',c=>{clearTimeout(t);reject(Error('bridge exited '+c));});let s='';child.stdout.on('data',b=>{s+=b;if(s.includes('loopback port '+port)){clearTimeout(t);resolve();}});});
 child.stderr.resume();
 const channel=process.env.JWOO_TEST_BROWSER||'chrome';if(!['chrome','msedge'].includes(channel))throw Error('unsupported test browser');
 browser=await chromium.launch({channel,headless:true});
 assert.ok(Number(browser.version().split('.')[0])>=145,'Chromium 145+ required for split permission');
 const context=await browser.newContext({serviceWorkers:'block'});
 const page=await context.newPage();
 const response=await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:30000});
 assert.ok(response?.ok());assert.equal(new URL(page.url()).origin,origin);
 assert.equal(await page.evaluate(()=>isSecureContext),true);
 const cdp=await context.newCDPSession(page),bcdp=await browser.newBrowserCDPSession();
 const info=await cdp.send('Target.getTargetInfo');
 assert.ok(info.targetInfo.browserContextId);
 const permission=async setting=>{await bcdp.send('Browser.setPermission',{permission:{name:'loopback-network'},setting,origin,browserContextId:info.targetInfo.browserContextId});assert.equal(await page.evaluate(async()=> (await navigator.permissions.query({name:'loopback-network'})).state),setting==='prompt'?'prompt':setting);};
 const request=async (route,token)=>page.evaluate(async({url,token})=>{try{const r=await fetch(url,{mode:'cors',cache:'no-store',targetAddressSpace:'loopback',headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(5000)});return {status:r.status,body:await r.json()};}catch(e){return {blocked:true,name:e.name};}},{url:local+route,token});
 await permission('denied');assert.equal((await request('/health')).blocked,true);
 await permission('granted');assert.equal((await request('/health')).status,200);
 assert.equal((await request('/voices')).status,401);
 assert.equal((await request('/voices','invalid')).status,401);
 assert.deepEqual(await request('/voices',key),{status:200,body:{voices:[]}});
 await permission('denied');assert.equal((await request('/voices',key)).blocked,true);
 await permission('granted');assert.equal((await request('/voices',key)).status,200);
 await permission('prompt');
 console.log('PASS_STAGE0_PUBLIC_HTTPS_CHROME_LOOPBACK deny=true grant=true unauthenticatedBlocked=true revoke=true reconnect=true syntheticBackend=true OSDialogNotTested=true channel='+channel+' version='+browser.version());
}finally{
 await browser?.close();
 if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done;}
 backend.closeAllConnections();if(backend.listening)await new Promise(r=>backend.close(r));
 await rm(dir,{recursive:true,force:true});
}
