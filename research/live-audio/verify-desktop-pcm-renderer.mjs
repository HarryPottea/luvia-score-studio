// Actual shipped-source renderer + Chromium audio thread + local engine + WORLD.
// Fixture records the software graph, not physical speaker or headphone latency.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import {encodePcm16} from '../../src/vocal-workflow.js';

const root=fileURLToPath(new URL('../../',import.meta.url)),dir=await mkdtemp(path.join(tmpdir(),'jwoo-pcm-app-'));
const worker=path.resolve(process.argv[2]),rate=48000,frames=rate*3+17;
const desktop=randomBytes(32).toString('hex'),web=randomBytes(32).toString('hex');
const bytes=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>.15*Math.sin(2*Math.PI*220*i/rate)}));
const sha=createHash('sha256').update(bytes).digest('hex');
const server=createServer(async(req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><title>J-WOO renderer fixture</title><button>Play</button>');}
 if(req.url==='/source.wav'){res.writeHead(200,{'content-type':'audio/wav'});return res.end(bytes);}
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(!/^\/src\/[a-z][a-z0-9-]+\.js$/.test(pathname)){res.writeHead(404);return res.end();}
 try{const data=await readFile(path.join(root,pathname));res.writeHead(200,{'content-type':'text/javascript'});res.end(data);}
 catch{res.writeHead(404);res.end();}
});
let child,browser,exited;
try{
 server.listen(19474,'127.0.0.1');await once(server,'listening');
 const site='http://127.0.0.1:'+server.address().port;
 const port=19473;
 const engine='http://127.0.0.1:'+port;
 child=spawn(process.execPath,['--input-type=module','-e',"const s=await import('./vocal-engine/server.mjs');process.stdin.once('data',async()=>{if(!await s.stopBridge())process.exitCode=1;});process.stdin.resume();process.stdin.once('end',()=>process.stdin.pause());"],{
  env:{...process.env,CI:'true',JWOO_PORT:String(port),JWOO_ORIGIN:'https://j-woo.production-cew.com',JWOO_REVIEW_ORIGIN:site,JWOO_STUDIO_LAUNCH_TOKEN:desktop,JWOO_VOCAL_KEY:web,
   JWOO_RENDERER:process.execPath,JWOO_MANAGED_INSTALL:'1',JWOO_ENGINE_DATA:path.join(dir,'ManagedData'),JWOO_MODELS:path.join(dir,'models.managed.json'),JWOO_SESSION_FILE:path.join(dir,'browser-session.json'),JWOO_LIVE_PREVIEW_NATIVE:worker},
  stdio:['pipe','pipe','pipe']});
 exited=once(child,'close');child.stdout.resume();let stderr='';child.stderr.on('data',b=>stderr+=b);
 let ready=false;
 for(let n=0;n<100;n++){try{const r=await fetch(engine+'/health',{headers:{Origin:site}});ready=(await r.json()).livePitchPreview===true;if(ready)break;}catch{}await wait(50);}
 assert.ok(ready,stderr);
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(site);
 const result=await page.evaluate(async({engine,desktop,sha,frames})=>{
  const {createPcmPreview}=await import('/src/vocal-pcm-preview.js'),{ANALYSIS_VERSION}=await import('/src/vocal-analysis.js');
  const bytes=new Uint8Array(await (await fetch('/source.wav')).arrayBuffer());
  const context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
  const NativeNode=window.AudioWorkletNode,pcm=[],clock=[],steps=[];
  const taps=context.createScriptProcessor(512,1,1);
  taps.onaudioprocess=e=>{for(const sample of e.inputBuffer.getChannelData(0))pcm.push(sample);};
  taps.connect(context.destination);
  window.AudioWorkletNode=class extends NativeNode{connect(at){super.connect(taps);return super.connect(at);}};
  const plan={duration:2880,tempos:[{position:0,bpm:120}],notes:[{position:0,duration:2880,tone:57,lyric:'아'}]};
  const analysis={version:ANALYSIS_VERSION,sourceSha256:sha,rate:48000,samples:frames,hopMs:10,frames:Array.from({length:Math.ceil(frames/480)},()=>[220,-.15,.15,.1])};
  let transition=0,transport,finishing=0;
  const finish=new Promise((resolve,reject)=>{
   const fail=()=>reject(Error('fixture timed out'));
   const timer=setTimeout(fail,12000);
   transport=createPcmPreview({context,analysis,source:{bytes,plan},
    request:async(url,opts)=>{
     if(url.endsWith('/step')){const payload=JSON.parse(opts.body);if(payload.edit)steps.push({at:payload.edit.start,cents:Math.max(...payload.edit.cents),min:Math.min(...payload.edit.cents)});}
     return fetch(engine+url,{...opts,headers:{...opts.headers,Authorization:'Bearer '+desktop}});
    },
    onClock:sec=>{if(clock.at(-1)>=sec){reject(Error('clock regressed'));return;}clock.push(sec);
     if(transition===0&&sec>.55){transition++;for(const center of [50,100,200])transport.update([{index:0,edit:{center}}]);}
     if(transition===1&&sec>1.6){transition++;transport.update([{index:0,edit:{center:-200}}]);}},
    onDone:()=>{finishing++;clearTimeout(timer);resolve();},onError:e=>{clearTimeout(timer);reject(e);}});
   void transport.start();
  });
  try{
   await finish;await transport.close();await new Promise(r=>setTimeout(r,100));
   // Trim graph setup silence. Stable windows are far from edit transitions.
   const begin=pcm.findIndex(v=>Math.abs(v)>.01),hz=(from,to)=>{
    const z=[];for(let i=begin+from*48000;i<begin+to*48000;i++)if(pcm[i-1]<=0&&pcm[i]>0)z.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
    return 48000*(z.length-1)/(z.at(-1)-z[0]);
   };
   return {frequencies:[hz(.15,.45),hz(.8,1.3),hz(1.9,2.55)],clockCount:clock.length,lastClock:clock.at(-1),steps,finishing};
  }finally{await transport.close();await context.close();window.AudioWorkletNode=NativeNode;}
 },{engine,desktop,sha,frames});
 assert.deepEqual(errors,[]);assert.equal(result.finishing,1);assert.ok(result.lastClock>2.99);
 for(const [i,cents] of [0,200,-200].entries())assert.ok(Math.abs(1200*Math.log2(result.frequencies[i]/220)-cents)<17,JSON.stringify(result));
 assert.ok(result.steps.some(s=>s.cents===200));assert.ok(result.steps.some(s=>s.min===-200));
 assert.ok(!result.steps.some(s=>s.cents===50||s.cents===100));
 console.log(JSON.stringify({...result,frames,physicalLatencyMeasured:false}));
 child.stdin.end('STOP\n');assert.equal((await exited)[0],0,stderr);
}finally{
 await browser?.close();if(child?.exitCode===null){child.kill();await exited;}
 server.close();await rm(dir,{recursive:true,force:true});
}
