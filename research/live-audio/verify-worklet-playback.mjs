// Browser audio-thread integration proof using the real native worker and a
// generated fixture. This harness listens on a random loopback-only port and
// serves only the fixture and bounded PCM requests. This does not measure physical output latency.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';

const rate=48000,dir=await mkdtemp(join(tmpdir(),'jwoo-worklet-')),bin=resolve(process.argv[2]);
const lookahead=Number(process.env.JWOO_LOOKAHEAD??2048);
let server,browser,child;
try{
 const f=Buffer.alloc(rate*4*4);
 for(let i=0;i<rate*4;i++){const q=2*Math.PI*220*i/rate;f.writeFloatLE(.16*Math.sin(q)+.02*Math.sin(2*q),i*4);}
 const input=join(dir,'preuve.pcm');await writeFile(input,f);
 child=spawn(bin,[input],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 const exit=once(child,'close');
 let stderr='';child.stderr.on('data',b=>stderr+=b);
 const iter=child.stdout[Symbol.asyncIterator]();let buffer=Buffer.alloc(0);
 async function grow(){const r=await iter.next();if(r.done)throw Error('worker ended: '+stderr);buffer=Buffer.concat([buffer,r.value]);}
 async function line(){while(buffer.indexOf(10)<0)await grow();const n=buffer.indexOf(10),s=buffer.subarray(0,n).toString();buffer=buffer.subarray(n+1);return s;}
 async function bytes(n){while(buffer.length<n)await grow();const b=buffer.subarray(0,n);buffer=buffer.subarray(n);return b;}
 assert.match(await line(),/^READY 192000 /);
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined,
  args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage(),exceptions=[];
 page.on('pageerror',e=>exceptions.push(String(e)));
 const script=await readFile(new URL('./pcm-preview-worklet.js',import.meta.url));
 let inflight=false,nativeCursor=0,revision=0;
 const token=randomBytes(24).toString('hex');
 server=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><title>J-WOO native PCM fixture</title>');}
  if(req.method==='GET'&&req.url==='/worklet.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(script);}
  if(req.url!=='/step'||req.method!=='POST'||req.headers['x-fixture-token']!==token||inflight){res.writeHead(404);return res.end();}
  inflight=true;
  try{
   let size=0;const chunks=[];
   for await(const chunk of req){size+=chunk.length;if(size>256)throw Error('request cap');chunks.push(chunk);}
   const m=JSON.parse(Buffer.concat(chunks).toString());
   if(m.edit){
    const {cents,frame}=m.edit;
    assert.ok([200,-200,0].includes(cents)&&Number.isInteger(frame)&&frame>=0&&frame<=250);
    child.stdin.write('PATCH '+(++revision)+' '+frame+' 100 '+Array(100).fill(cents).join(' ')+'\n');
    assert.match(await line(),new RegExp('^OK '+revision+' '));
   }
   child.stdin.write('PULL 4\n');
   const [kind,rev,start,count]=(await line()).split(' ');
   assert.equal(kind,'PCM');assert.equal(+rev,revision);assert.equal(+start,nativeCursor);assert.equal(+count,512);
   const pcm=await bytes(+count*4);nativeCursor+=+count;
   res.writeHead(200,{'content-type':'application/octet-stream','x-start':start});res.end(pcm);
  }catch(e){exceptions.push(String(e));res.writeHead(500);res.end();}
  finally{inflight=false;}
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 await page.goto(origin);
 const result=await page.evaluate(async ({lookahead,token})=>{
  const ctx=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
  if(ctx.sampleRate!==48000)throw Error('fixture requires 48kHz');
  await ctx.audioWorklet.addModule('/worklet.js');
  const epoch='browser-fixture', graph=new AudioWorkletNode(ctx,'jwoo-pcm-preview',
   {numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{epoch,captureFrames:120000}});
  let sent=0,read=0,pending=null,stepping=false,closing=false;
  const edits=[],targets=[{at:28800,cents:200},{at:55200,cents:-200},{at:81600,cents:0}];
  const outcome=new Promise((resolve,reject)=>{
   graph.port.onmessage=({data:m})=>{
    if(m.type==='error'){reject(Error(m.reason));return;}
    if(m.type==='done'){closing=true;resolve(m);return;}
    if(m.type!=='clock')return;
    read=m.read;
    if(targets.length&&read>=targets[0].at){
     const {cents}=targets.shift();pending={cents,frame:Math.floor(read/480)};
     edits.push({at:read,cents});
    }
    void fill().catch(reject);
   };
   graph.onprocessorerror=()=>reject(Error('audio processor failed'));
  });
  async function fill(){
   if(stepping||closing)return;
   stepping=true;
   try{
    while(!closing&&(sent-read<lookahead||pending)){
     const edit=pending;pending=null;
     const r=await fetch('/step',{method:'POST',body:JSON.stringify({edit}),headers:{'Content-Type':'application/json','x-fixture-token':token}});
     if(!r.ok)throw Error('native interface failed '+r.status);
     const start=Number(r.headers.get('x-start')),pcm=new Float32Array(await r.arrayBuffer());
     if(start!==sent||pcm.length!==512)throw Error('invalid worker packet');
     sent+=pcm.length;
     graph.port.postMessage({type:'pcm',epoch,start,pcm},[pcm.buffer]);
    }
   }finally{stepping=false;}
  }
  await fill();
  graph.connect(ctx.destination);graph.port.postMessage({type:'start',epoch});await ctx.resume();
  let timer;
  try{
   const sample=await Promise.race([outcome,new Promise((_,rej)=>timer=setTimeout(()=>rej(Error('audio timeout')),10000))]);
   const {pcm,underruns}=sample;
   const crossing=[];
   for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)crossing.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
   const pitch=(lo,hi)=>{
    const a=crossing.filter(x=>x>=lo&&x<=hi);
    const p=a.slice(1).map((x,i)=>x-a[i]).sort((x,y)=>x-y);
    return 48000/p[Math.floor(p.length/2)];
   };
   const baseline=pitch(9600,23040);
   const points=edits.map(({at,cents})=>{
    const hz=baseline*2**(cents/1200), idx=crossing.findIndex(x=>x>=at);
    let stable=null;
    for(let i=idx;i>=0&&i+4<crossing.length&&crossing[i]<at+12000;i++){
     if([0,1,2,3].every(j=>Math.abs(48000/(crossing[i+j+1]-crossing[i+j])-hz)<hz*.025)){stable=(crossing[i]-at)/48;break;}
    }
    return {at,cents,outputHz:pitch(at+8500,at+12000),firstStableSampleMs:stable};
   });
   return {baseline,points,underruns,rendered:sample.read,lookahead,physicalLatencyMeasured:false};
  } finally {clearTimeout(timer);await ctx.close();}
 },{lookahead,token});
 assert.deepEqual(exceptions,[]);
 assert.equal(result.points.length,3);
 assert.ok(Math.abs(result.baseline-220)<3);
 for(const {cents,outputHz,firstStableSampleMs} of result.points){
  assert.ok(Math.abs(1200*Math.log2(outputHz/result.baseline)-cents)<15,JSON.stringify(result));
  assert.ok(firstStableSampleMs!==null,JSON.stringify(result));
 }
 // Assertion is opt-in to enable collecting engineering diagnostics at tighter queues.
 if(process.env.JWOO_REQUIRE_NO_UNDERRUNS==='1')assert.equal(result.underruns,0,JSON.stringify(result));
 console.log(JSON.stringify(result));
 child.stdin.end('QUIT\n');assert.equal((await exit)[0],0);
}finally{
 if(child?.exitCode===null)child.kill();
 await browser?.close();
 server?.closeAllConnections();
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 await rm(dir,{recursive:true,force:true});
}
