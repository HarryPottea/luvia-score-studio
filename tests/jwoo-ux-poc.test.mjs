import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
test('Stage 0: existing bridge authentication boundaries (synthetic backend; not a browser or singing test)', {timeout:20000}, async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'jwoo-ux-poc-'));
 const origin='http://127.0.0.1:19472',key='isolated-poc-only-0123456789abcdef';
 const backend=http.createServer((req,res)=>{if(req.headers['x-api-key']!=='poc-backend'){res.writeHead(401);res.end();return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/phonemizers'?[{type:'OpenUtau.Core.DiffSinger.DiffSingerKoreanPhonemizer'}]:[]));});
 let child;
 try{
  await writeFile(path.join(dir,'models.json'),'{"voices":[]}');
  backend.listen(0,'127.0.0.1');await once(backend,'listening');
  child=spawn(process.execPath,[fileURLToPath(new URL('../vocal-engine/server.mjs',import.meta.url))],{env:{...process.env,JWOO_PORT:'19473',JWOO_ORIGIN:origin,JWOO_VOCAL_KEY:key,JWOO_MODELS:path.join(dir,'models.json'),JWOO_RENDERER:'',JWOO_PAIRING:'0',OPENUTAU_API_KEY:'poc-backend',OPENUTAU_URL:'http://127.0.0.1:'+backend.address().port},stdio:['ignore','pipe','pipe']});
  let started=false;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),5000);child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',c=>{clearTimeout(timer);if(!started)reject(Error('bridge exited '+c));});let stdout='';child.stdout.on('data',c=>{stdout+=c;if(stdout.includes('loopback port 19473')){started=true;clearTimeout(timer);resolve();}});});
  const request=(route,{requestOrigin=origin,token,method='GET'}={})=>fetch('http://127.0.0.1:19473'+route,{method,headers:{Origin:requestOrigin,...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(3000)});
  assert.equal((await request('/health')).status,200);
  assert.equal((await request('/voices')).status,401);
  assert.equal((await request('/voices',{token:'incorrect'})).status,401);
  assert.equal((await request('/voices',{token:key,requestOrigin:'https://untrusted.invalid'})).status,403);
  const authorized=await request('/voices',{token:key});assert.equal(authorized.status,200);assert.deepEqual(await authorized.json(),{voices:[]});
  assert.equal((await request('/pair',{method:'POST'})).status,401);
  assert.equal((await request('/install',{method:'POST',token:key})).status,404);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null){const ended=once(child,'exit');child.kill();await ended;}backend.closeAllConnections();if(backend.listening)await new Promise(resolve=>backend.close(resolve));await rm(dir,{recursive:true,force:true});}
});
