// Actual loopback HTTP bridge + actual WORLD worker; app UI/hardware excluded.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
const worker=path.resolve(process.argv[2]),packer=process.argv[3]?path.resolve(process.argv[3]):null,dir=await mkdtemp(path.join(tmpdir(),'jwoo-preview-bridge-test-'));
const desktop=randomBytes(32).toString('hex'),web=randomBytes(32).toString('hex');
const site='http://127.0.0.1:19474',webSite='https://j-woo.production-cew.com',engine='http://127.0.0.1:19473';
const env={...process.env,CI:'true',JWOO_PORT:'19473',JWOO_ORIGIN:webSite,JWOO_REVIEW_ORIGIN:site,JWOO_STUDIO_LAUNCH_TOKEN:desktop,JWOO_VOCAL_KEY:web,
 JWOO_RENDERER:process.execPath,JWOO_MANAGED_INSTALL:'1',JWOO_ENGINE_DATA:path.join(dir,'ManagedData'),JWOO_MODELS:path.join(dir,'models.managed.json'),
 JWOO_SESSION_FILE:path.join(dir,'browser-session.json'),JWOO_LIVE_PREVIEW_NATIVE:worker,...(packer?{JWOO_LIVE_PREVIEW_PACKER:packer}:{})};
let child,exited;
const hex=b=>createHash('sha256').update(b).digest('hex');
const rate=48000;
const request=(url,{body,type='application/json',origin=site,key=desktop,sha,method='POST'}={})=>fetch(engine+url,{method,body,headers:{Origin:origin,Authorization:'Bearer '+key,'Content-Type':type,...(sha?{'X-JWOO-Source-SHA':sha}:{})},signal:AbortSignal.timeout(7000)});
try{
 child=spawn(process.execPath,['--input-type=module','-e',"const s=await import('./vocal-engine/server.mjs');process.stdin.once('data',async()=>{if(!await s.stopBridge())process.exitCode=1;});process.stdin.resume();process.stdin.once('end',()=>process.stdin.pause());"],{env,stdio:['pipe','pipe','pipe']});
 exited=once(child,'close');
 let stderr='';child.stderr.on('data',b=>stderr+=b);child.stdout.resume();
 let health;
 for(let i=0;i<100;i++){try{health=await request('/health',{method:'GET'});if(health.ok)break;}catch{}await wait(50);}
 assert.ok(health?.ok,stderr);const local=await health.json();assert.equal(local.livePitchPreview,true);
 assert.equal(local.livePreparedPreview,packer?true:undefined);
 const ordinary=await (await request('/health',{method:'GET',origin:webSite,key:web})).json();
 assert.equal(ordinary.livePitchPreview,undefined);assert.equal(ordinary.livePreparedPreview,undefined);
 const preflight=(target,origin)=>fetch(engine+target,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}});
 const allowed=await preflight('/preview/step',site);
 assert.equal(allowed.status,204);assert.equal(allowed.headers.get('access-control-max-age'),'120');
 assert.equal((await preflight('/preview/step',webSite)).headers.get('access-control-max-age'),null);
 assert.equal((await preflight('/analyze',site)).headers.get('access-control-max-age'),null);
 assert.equal((await preflight('/preview/step','https://unrelated.invalid')).status,403);
 const wav=Buffer.from(encodePcm16({rate,channels:1,frames:rate*3,sample:i=>.15*Math.sin(2*Math.PI*220*i/rate)})),source=readPcmWav(wav),sha=hex(wav);
 if(packer){
  const testPlan={duration:1920,tempos:[{position:0,bpm:100}],notes:[{position:0,duration:1920,tone:57,lyric:'아'}]};
  const testBody=JSON.stringify({modelId:'jwoo-prepared-test-tone',plan:testPlan,style:{}});
  assert.equal((await request('/render',{body:testBody,origin:webSite,key:web})).status,403);
  assert.equal((await request('/render',{body:testBody,key:web})).status,403);
  const test=await request('/render',{body:testBody});
  assert.equal(test.status,200);
  const tone=readPcmWav(new Uint8Array(await test.arrayBuffer()));
  assert.equal(tone.rate,48000);assert.equal(tone.frames,115200);assert.ok(Math.abs(tone.sample(500))>.001);
  const prepare=(origin,key,sourceSha=sha)=>request('/preview/prepare',{body:wav,type:'audio/wav',origin,key,sha:sourceSha});
  assert.equal((await prepare(webSite,web)).status,403);
  assert.equal((await prepare(site,web)).status,403);
  assert.equal((await prepare('https://unrelated.invalid',desktop)).status,403);
  assert.equal((await prepare(site,desktop,'0'.repeat(64))).status,400);
  const f=await prepare(site,desktop);assert.equal(f.status,200);
  assert.equal(f.headers.get('x-jwoo-source-sha'),sha);assert.equal(f.headers.get('x-jwoo-prepared-hit'),'0');
  const prepared=Buffer.from(await f.arrayBuffer());assert.equal(prepared.readUInt32LE(0),0x3154574a);
  assert.equal(prepared.readUInt32LE(12),source.frames);
  const h=await prepare(site,desktop);assert.equal(h.headers.get('x-jwoo-prepared-hit'),'1');
  assert.deepEqual(Buffer.from(await h.arrayBuffer()),prepared);
 }
 const open=(origin,key,sourceSha=sha)=>request('/preview/open',{body:wav,type:'audio/wav',origin,key,sha:sourceSha});
 assert.equal((await open(webSite,web)).status,403);
 assert.equal((await open('https://unrelated.invalid',desktop)).status,403);
 assert.equal((await open(site,desktop,'a'.repeat(64))).status,400);
 const first=await open(site,desktop);assert.equal(first.status,200,stderr);
 const {epoch,sourceSha}=await first.json();assert.equal(sourceSha,sha);
 const step=(m)=>request('/preview/step',{body:JSON.stringify({epoch,blocks:8,...m})});
 const dry=await step();assert.equal(dry.status,200);assert.equal(dry.headers.get('x-jwoo-start'),'0');
 const raw=Buffer.from(await dry.arrayBuffer());assert.equal(raw.length,4096);for(let i=0;i<1024;i++)assert.equal(raw.readFloatLE(i*4),source.sample(i));
 assert.equal((await step({edit:{revision:1,start:0,cents:[50],wet:[2]}})).status,400);
 const ctl={revision:1,start:0,cents:Array(100).fill(200),wet:Array.from({length:100},(_,i)=>i>=22&&i<=27?0:1)};
 const pcm=[];
 for(let j=0;j<26;j++){
  const res=await step(j===0?{edit:ctl}:{});
  assert.equal(res.status,200,stderr);assert.match(res.headers.get('x-jwoo-step-ms'),/^\d+\.\d{3}$/);assert.equal(+res.headers.get('x-jwoo-start'),(j+1)*1024);assert.equal(+res.headers.get('x-jwoo-revision'),1);
  const b=Buffer.from(await res.arrayBuffer());for(let i=0;i<b.length;i+=4)pcm.push(b.readFloatLE(i));
 }
 for(let i=22*480;i<28*480;i++)assert.equal(pcm[i-1024],source.sample(i));
 const crossings=[];for(let i=15000;i<23000;i++)if(pcm[i-1]<=0&&pcm[i]>0)crossings.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
 const hz=rate*(crossings.length-1)/(crossings.at(-1)-crossings[0]);
 assert.ok(Math.abs(1200*Math.log2(hz/220)-200)<15,hz);
 assert.equal((await step({edit:ctl})).status,400);
 assert.equal((await request('/preview/close',{body:JSON.stringify({epoch})})).status,200);
 assert.equal((await step()).status,404);assert.equal(hex(wav),sha);
 console.log(JSON.stringify({dryExact:true,maskedRangeExact:true,editedHz:hz,wrongOriginDenied:true,ordinaryWebCredentialDenied:true,staleEditDenied:true,preparedSecurityVerified:!!packer,closedEpochDenied:true,physicalLatencyMeasured:false}));
 child.stdin.end('STOP\n');assert.equal((await exited)[0],0,stderr);
}finally{
 if(child?.exitCode===null){child.kill();await exited;}
 await rm(dir,{recursive:true,force:true});
}
