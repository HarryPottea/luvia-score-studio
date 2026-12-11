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
const worker=path.resolve(process.argv[2]),rate=48000,frames=rate*5+17;
const desktop=randomBytes(32).toString('hex'),web=randomBytes(32).toString('hex');
const mode=process.env.JWOO_GESTURE_MODE||'drift';
assert.ok(['drift','center','modulation'].includes(mode));
let phase=0;
const bytes=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>{
 if(mode!=='modulation')return .17*Math.sin(2*Math.PI*220*(Math.exp(Math.log(2)*i/rate/12)-1)/(Math.log(2)/12));
 const t=i/rate,cents=100*t+68*Math.sin(2*Math.PI*5*t);phase+=2*Math.PI*220*2**(cents/1200)/rate;
 return .17*Math.sin(phase)+.015*Math.sin(2*phase);
}}));
const sha=createHash('sha256').update(bytes).digest('hex');
const worldWasm=process.env.JWOO_WASM_FIXTURE_DIR?path.resolve(process.env.JWOO_WASM_FIXTURE_DIR):null;
let wasm;
const server=createServer(async(req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><title>J-WOO renderer fixture</title><button id=start>Play</button><div id=panel></div><canvas width=680 height=300></canvas><style>canvas{display:block}</style>');}
 if(req.url==='/fixture-worker.js'){
  // Disposable random engine key belongs to this local synthetic fixture only.
  // Unlike Playwright request interception this leaves PCM off the test runner.
  const key=JSON.stringify('Bearer '+desktop);
  res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});
  return res.end(String.raw`
   const original=globalThis.fetch.bind(globalThis), backlog=[];
   self.onmessage=e=>backlog.push(e);
   globalThis.fetch=(url,options)=>{
    if(!/^http:\/\/127\.0\.0\.1:19473\/preview\/(open|step|close)$/.test(url))throw Error('fixture scope');
    return original(url,{...options,headers:{...options.headers,Authorization:${key}}});
   };
   await import('/src/vocal-pcm-pull-worker.js');
   for(const event of backlog)self.onmessage(event);
  `);
 }
 if(req.url==='/fixture-capture.js'){
  res.writeHead(200,{'content-type':'text/javascript'});return res.end(`
   class Capture extends AudioWorkletProcessor {
    constructor(){super();this.data=new Float32Array(1024);this.length=0;}
    process(ins){const input=ins[0]?.[0];if(!input)return true;
     if(this.length===0)this.first=currentFrame;
     this.data.set(input,this.length);this.length+=input.length;
     if(this.length===this.data.length){this.port.postMessage({frame:this.first,pcm:this.data},[this.data.buffer]);this.data=new Float32Array(1024);this.length=0;}return true;}
   }
   registerProcessor('fixture-capture',Capture);`);
 }
 if(req.url==='/source.wav'){res.writeHead(200,{'content-type':'audio/wav'});return res.end(bytes);}
 if(worldWasm&&req.url==='/research.wasm'){res.writeHead(200,{'content-type':'application/wasm'});return res.end(wasm);}
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(!/^\/(?:src\/[a-z][a-z0-9-]+\.js|research\/live-audio\/(?:cycle-preview|world-wasm)-(?:adapter|core|worklet)\.mjs)$/.test(pathname)){res.writeHead(404);return res.end();}
 try{const data=await readFile(path.join(root,pathname));res.writeHead(200,{'content-type':'text/javascript'});res.end(data);}
 catch{res.writeHead(404);res.end();}
});
let child,browser,exited;
try{
 if(worldWasm)wasm=await readFile(path.join(worldWasm,'jwoo-world-research.wasm'));
 server.listen(19474,'127.0.0.1');await once(server,'listening');
 const site='http://127.0.0.1:'+server.address().port;
 const port=19473;
 const engine='http://127.0.0.1:'+port;
 child=spawn(process.execPath,['--input-type=module','-e',"const s=await import('./vocal-engine/server.mjs');process.stdin.once('data',async()=>{if(!await s.stopBridge())process.exitCode=1;});process.stdin.resume();process.stdin.once('end',()=>process.stdin.pause());"],{
  env:{...process.env,CI:'true',JWOO_PORT:String(port),JWOO_ORIGIN:'https://j-woo.production-cew.com',JWOO_REVIEW_ORIGIN:site,JWOO_STUDIO_LAUNCH_TOKEN:desktop,JWOO_VOCAL_KEY:web,
   JWOO_RENDERER:process.execPath,JWOO_MANAGED_INSTALL:'1',JWOO_ENGINE_DATA:path.join(dir,'ManagedData'),JWOO_MODELS:path.join(dir,'models.managed.json'),JWOO_SESSION_FILE:path.join(dir,'browser-session.json'),JWOO_LIVE_PREVIEW_NATIVE:worker,...(worldWasm?{JWOO_LIVE_PREVIEW_PACKER:path.join(worldWasm,'pack-world-features')}:{}),JWOO_ANALYZER:path.resolve(process.argv[3])},
  stdio:['pipe','pipe','pipe']});
 exited=once(child,'close');child.stdout.resume();let stderr='';child.stderr.on('data',b=>stderr+=b);
 let ready=false;
 for(let n=0;n<100;n++){try{const r=await fetch(engine+'/health',{headers:{Origin:site}});const health=await r.json();ready=health.livePitchPreview===true&&(!worldWasm||health.livePreparedPreview===true);if(ready)break;}catch{}await wait(50);}
 assert.ok(ready,stderr);
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage(),errors=[],cycle=process.env.JWOO_CYCLE_FIXTURE==='1',direct=!!worldWasm||cycle,threaded=!direct&&process.env.JWOO_THREADED==='1';
 page.on('pageerror',e=>errors.push(e.message));await page.goto(site);
 const creditDriven=process.env.JWOO_CLOCK_PUMP!=='1',queueFrames=Number(process.env.JWOO_QUEUE_FRAMES||1536),steadyBatch=process.env.JWOO_STEADY_BATCH?Number(process.env.JWOO_STEADY_BATCH):undefined;
 await page.evaluate(async({engine,desktop,queueFrames,steadyBatch,creditDriven,threaded,cycle,wasmFixture,direct,mode})=>{
  const {mountTuningControls}=await import('/src/vocal-tuning-panel.js');
  let makePreview=cycle?(await import('/research/live-audio/cycle-preview-adapter.mjs')).createCycleFixturePreview:undefined;
  const {mapAnalysisToScore}=await import('/src/vocal-analysis.js');
  const bytes=new Uint8Array(await (await fetch('/source.wav')).arrayBuffer());
  const pcm=[],clocks=[],requests=[],patches=[],metrics=[];let commits=0,graphs=0,context,captureStart=null,worldGraphStart=null,captureGap=false,releaseGate=null,gateWaiting=false;
  const Context=window.AudioContext,Worklet=window.AudioWorkletNode;
  if(threaded){const NativeWorker=window.Worker;window.Worker=class extends NativeWorker{
   constructor(url,options){
    if(!String(url).endsWith('/src/vocal-pcm-pull-worker.js'))throw Error('unexpected fixture worker');
    super('/fixture-worker.js',options);
   }
  };}
  window.AudioContext=class extends Context{constructor(...a){super(...a);context=this;
   const add=this.audioWorklet.addModule.bind(this.audioWorklet);
   this.audioWorklet.addModule=(...args)=>Promise.all([add(...args),add('/fixture-capture.js')]);}};
  window.AudioWorkletNode=class extends Worklet{
   constructor(...args){super(...args);graphs++;
    if(wasmFixture)this.port.addEventListener('message',e=>{if(e.data?.type==='first')worldGraphStart=e.data.frame;});
   }
   connect(dest){const tap=new Worklet(context,'fixture-capture',{numberOfInputs:1,numberOfOutputs:1});
    tap.port.onmessage=({data})=>{if(captureStart===null)captureStart=data.frame;if(captureStart+pcm.length!==data.frame)captureGap=true;for(const v of data.pcm)pcm.push(v);};
    tap.connect(dest);super.connect(tap);return super.connect(dest);}
  };
  const request=(url,opts)=>{
   requests.push(url);
   if(url==='/preview/step'){const patch=JSON.parse(opts.body).edit;if(patch)patches.push({revision:patch.revision,min:Math.min(...patch.cents),max:Math.max(...patch.cents)});}
   const response=fetch(engine+url,{...opts,headers:{...opts.headers,Authorization:'Bearer '+desktop}});
   if(direct&&url==='/tune'&&requests.filter(x=>x==='/tune').length===1){
    const gate=new Promise(resolve=>{releaseGate=resolve;gateWaiting=true;});
    return Promise.all([response,gate]).then(([v])=>v);
   }
   return response;
  };
  const plan={duration:4800,tempos:[{position:0,bpm:120}],notes:[{position:0,duration:4800,tone:59,lyric:'아'}]};
  const a=await request('/analyze',{method:'POST',headers:{'Content-Type':'audio/wav'},body:bytes});
  if(!a.ok)throw Error('initial analysis '+a.status);
  const analysis=await a.json(),mapping=mapAnalysisToScore(analysis,plan),canvas=document.querySelector('canvas'),host=document.querySelector('#panel');
  if(wasmFixture){
   const [{makeWorldFixture},module,response]=await Promise.all([
    import('/research/live-audio/world-wasm-adapter.mjs'),
    WebAssembly.compileStreaming(fetch('/research.wasm')),
    request('/preview/prepare',{method:'POST',headers:{'Content-Type':'audio/wav','X-JWOO-Source-SHA':analysis.sourceSha256},body:bytes})
   ]);
   if(!response.ok||response.headers.get('X-JWOO-Source-SHA')!==analysis.sourceSha256)throw Error('prepared source rejected '+response.status);
   makePreview=makeWorldFixture(module,await response.arrayBuffer());
  }

  const geometry=()=>({width:680,height:300,left:48,right:672,top:22,bottom:265,minMidi:51,maxMidi:67,start:0,span:5});
  const state=mountTuningControls({host,canvas,geometry,request,available:()=>true,locked:()=>false,
   setLock:()=>{throw Error('live commit blocked UI');},repaint:()=>{},saveTuned:()=>{},
   professionalDesktop:()=>true,liveOptions:()=>({enabled:true,makePreview,renderer:{queueFrames,steadyBatch,creditDriven,...(threaded?{engineOrigin:engine}:{}),onMetrics:v=>metrics.push(v)}}),
   onClock:v=>{if(v!==null)clocks.push(v);},onCommit:()=>{commits++;}});
  state.bind({bytes,plan},analysis,mapping);
  document.querySelector('#start').onclick=()=>state.startLive();
  const published=[];
  new MutationObserver(()=>{const sha=host.firstChild.dataset.tuningSha;if(sha)published.push(sha);})
   .observe(host.firstChild,{attributes:true,attributeFilter:['data-tuning-sha']});
  function s(){const snapshot=state.snapshot(),out=snapshot?.output;
   return {gateWaiting,exportReady:!!out,exactNeutral:!!out&&out.bytes.length===bytes.length&&out.bytes.every((v,i)=>v===bytes[i]),published:published.slice(),
   clock:clocks.at(-1)||0,commits,graphs,lastMetrics:metrics.at(-1),state:host.firstChild.dataset.tuningState,
   live:host.firstChild.dataset.livePreview||null,failure:host.firstChild.dataset.livePreviewFailure||null,failureFrame:Number(host.firstChild.dataset.livePreviewFailureFrame)||null,status:host.querySelector('[data-tuning-status]').textContent,liveStatus:host.querySelector('[data-live-audio-status]').textContent,
   opened:requests.filter(x=>x==='/preview/open').length,prepared:requests.filter(x=>x==='/preview/prepare').length,tuningRequests:requests.filter(x=>x==='/tune').length,history:snapshot?.history};}
  let gestureSample,releaseSample,undoSample,gestureFrame;
  canvas.addEventListener('pointermove',e=>{if(e.buttons===1&&gestureSample===undefined){gestureSample=Math.round((clocks.at(-1)||0)*48000);gestureFrame=Math.round(context.currentTime*48000);}});
  canvas.addEventListener('pointerup',()=>{releaseSample=Math.round((clocks.at(-1)||0)*48000);});
  host.querySelector('[data-tuning-action=undo]').addEventListener('click',()=>{undoSample=Math.round((clocks.at(-1)||0)*48000);});
  window.fixture={s,settled:()=>state.stopLive(),releaseGate(){gateWaiting=false;releaseGate?.();},points(){const r=canvas.getBoundingClientRect(),g=geometry();
   const y=r.top+g.top+(g.maxMidi-mapping.notes[0].centerCents/100)/(g.maxMidi-g.minMidi)*(g.bottom-g.top);
   return {x:r.left+110,y,dy:2/(g.maxMidi-g.minMidi)*(g.bottom-g.top)+.5};},
   result(){const pos=worldGraphStart===null?pcm.findIndex(v=>Math.abs(v)>.001)-1:worldGraphStart-captureStart,raw=new DataView(bytes.buffer,bytes.byteOffset),cents=(sample,size=768)=>{
    const z=[];for(let j=pos+sample;j<pos+sample+size;j++)if(pcm[j-1]<=0&&pcm[j]>0)z.push(j-1-pcm[j-1]/(pcm[j]-pcm[j-1]));
    const periods=z.slice(1).map((v,i)=>v-z[i]).sort((a,b)=>a-b);return 1200*Math.log2(48000/periods[periods.length>>1]/220);
   };
   let change=null,quiet=0;
   for(let i=gestureSample;i<releaseSample-8;i++){let changed=true;for(let j=0;j<8;j++)if(Math.abs(pcm[pos+i+j]-raw.getInt16(44+2*(i+j),true)/32768)<.001){changed=false;break;}if(changed){change=i;break;}}
   for(let i=gestureSample;i<undoSample;i+=128){let peak=0;for(let j=0;j<128;j++)peak=Math.max(peak,Math.abs(pcm[pos+i+j]));if(peak<.015)quiet++;}
   const f=(a,b)=>cents(Math.round((a+b)/2)-384);
   function wobble(a,b){
    const xs=[];
    for(let i=a;i<b;i+=512){const c=cents(i,768);if(Number.isFinite(c))xs.push(c-100*(i+384)/48000);}
    xs.sort((a,b)=>a-b);
    return xs[Math.floor(xs.length*.88)]-xs[Math.floor(xs.length*.12)];
   }
   const vibrato=mode==='modulation'?{
    before:wobble(gestureSample-17664,gestureSample-1024),
    pending:wobble(gestureSample+3072,releaseSample-1024),
    after:wobble(releaseSample+1024,undoSample-1024),
    restored:wobble(undoSample+4096,undoSample+24576)
   }:null;
   return {captured:pcm.length,captureGap,startAt:pos,worldGraphStart,gestureSample,releaseSample,undoSample,change,estimatedFirstChangeMs:change===null?null:(change-gestureSample)/48,
    graphEstimateMs:change===null||captureGap?null:(captureStart+pos+change-gestureFrame)/48,
    before:cents(gestureSample-2048),pending:f(gestureSample+6500,releaseSample),after:f(releaseSample+4096,undoSample),afterUndo:cents(undoSample+6500),quiet,vibrato,patches,metrics:[metrics[0],metrics.at(-1)].filter(Boolean),s:s()};}
  };
 },{engine,desktop,queueFrames,steadyBatch,creditDriven,threaded,cycle,wasmFixture:!!worldWasm,direct,mode});
 await page.locator('[data-tuning-action='+mode+']').click();await page.locator('#start').click();
 try{
  await page.waitForFunction(()=>window.fixture.s().clock>.60,null,{timeout:5000,polling:40});
 }catch(e){throw Error(JSON.stringify(await page.evaluate(()=>window.fixture.s())),{cause:e});}
 if(process.env.JWOO_MAIN_STALL==='1'){
  await page.evaluate(()=>{const until=performance.now()+55;while(performance.now()<until){/* test-only UI workload */}});
  await wait(45);const state=await page.evaluate(()=>window.fixture.s());
  assert.equal(state.failure,null,JSON.stringify(state));
 }
 const {x,y,dy}=await page.evaluate(()=>window.fixture.points());
 await page.mouse.move(x,y);await page.mouse.down();
 const burst=process.env.JWOO_GESTURE_BURST==='1';
 if(burst)for(const v of [.35,-.65,.82,-.4,.72,-.3,.9,-.2])await page.mouse.move(x,y+v*dy);
 await page.mouse.move(x,y+dy);
 await wait(340);
 const whileHeld=await page.evaluate(()=>window.fixture.s());
 await page.mouse.up();
 const released=await page.evaluate(()=>window.fixture.s());
 assert.equal(whileHeld.live,'playing',JSON.stringify(whileHeld));assert.equal(released.live,'playing',JSON.stringify(released));
 await wait(280);await page.locator('[data-tuning-action=undo]').click({timeout:1500});
 if(direct){
  const beforeStaleFinished=await page.evaluate(()=>window.fixture.s());
  assert.equal(beforeStaleFinished.gateWaiting,true);assert.equal(beforeStaleFinished.live,'playing');
  assert.equal(beforeStaleFinished.history.current.length,0);assert.equal(beforeStaleFinished.exportReady,false);
  await page.evaluate(()=>window.fixture.releaseGate());
 }
 await page.waitForFunction(()=>{const s=window.fixture.s();return s.failure||(!s.live&&s.clock>4.97);},null,{timeout:6200,polling:40});
 await page.waitForFunction(()=>window.fixture.s().state==='ready',null,{timeout:6500,polling:60});
 const r=await page.evaluate(()=>window.fixture.result());
 console.log(JSON.stringify({threaded,cycle,mode,burst,wasm:!!worldWasm,queueFrames,steadyBatch,creditDriven,...r,softwareEstimateOnly:true,physicalLatencyMeasured:false}));
 assert.deepEqual(errors,[]);
 assert.equal(whileHeld.commits,0);assert.equal(whileHeld.tuningRequests,0);
 assert.equal(released.commits,1);assert.equal(released.history.current[0].edit[mode],mode==='center'?-200:0);
 assert.equal(whileHeld.live,'playing');assert.equal(released.live,'playing');assert.equal(released.graphs,1);assert.equal(r.s.graphs,1);if(!threaded)assert.equal(r.s.opened,direct?0:1);
 assert.equal(r.s.prepared,worldWasm?1:0);if(worldWasm)assert.ok(Number.isInteger(r.worldGraphStart));
 assert.equal(r.s.history.current.length,0);assert.equal(r.s.history.future.length,1);
 if(direct){assert.equal(r.s.exactNeutral,true);assert.equal(new Set(r.s.published).size,1);assert.equal(r.s.tuningRequests,2);}
 if(mode==='drift'&&!threaded&&!direct)assert.ok(r.patches.some(p=>p.max>100&&p.max-p.min>35));assert.ok(r.change!==null&&r.change>r.gestureSample&&!r.captureGap&&r.graphEstimateMs>=0,JSON.stringify({change:r.change,from:r.gestureSample,graph:r.graphEstimateMs,gap:r.captureGap}));
 if(mode==='drift')assert.ok(Math.abs(r.pending-250)<30&&Math.abs(r.after-250)<30,JSON.stringify(r));
 if(mode==='center'){
  const heldTarget=100*((r.gestureSample+6500+r.releaseSample)/2)/48000-200;
  const releasedTarget=100*((r.releaseSample+4096+r.undoSample)/2)/48000-200;
  assert.ok(Math.abs(r.pending-heldTarget)<35&&Math.abs(r.after-releasedTarget)<35,JSON.stringify(r));
 }
 if(mode==='modulation'){
  const v=r.vibrato;assert.ok(v.before>90&&v.pending<65&&v.after<65&&v.restored>90,JSON.stringify(r));
 }else assert.ok(Math.abs(r.afterUndo-100*(r.undoSample+6884)/48000)<30,JSON.stringify(r));
 assert.equal(r.quiet,0);assert.equal(r.s.failure,null,JSON.stringify(r));assert.ok(r.s.clock>4.97,JSON.stringify(r));
 await page.evaluate(()=>window.fixture.settled());
 await browser.close();browser=null;
 child.stdin.end('STOP\n');assert.equal((await exited)[0],0,stderr);
}finally{
 await browser?.close();if(child?.exitCode===null){child.kill();await exited;}
 server.close();await rm(dir,{recursive:true,force:true});
}
