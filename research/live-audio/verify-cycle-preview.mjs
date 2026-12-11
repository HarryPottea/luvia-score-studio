// Research benchmark: real browser audio graph, cached signal preparation,
// canonical drift controls, synthetic audio only. No hardware latency claim.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {prepareCycles,RATE,HOP} from './cycle-preview-core.mjs';
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
import {ANALYSIS_VERSION} from '../../src/vocal-analysis.js';
import {createAnalysisService} from '../../vocal-engine/analysis-service.mjs';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../../',import.meta.url));
const baseHz=Number(process.env.JWOO_RESEARCH_F0||220);
assert.ok([110,220].includes(baseHz));
const length=RATE*4+17,gapStart=Math.floor(RATE*2.25),gapEnd=Math.floor(RATE*2.60);
const voiced=i=>i<gapStart||i>=gapEnd;
const hz=i=>i<gapStart?baseHz*Math.pow(2,140*i/RATE/1200):baseHz*196/220;
const phaseAt=i=>i<gapStart?2*baseHz*Math.PI*(Math.exp(Math.log(2)*140*i/RATE/1200)-1)/(Math.log(2)*140/1200):2*Math.PI*baseHz*196/220*(i-gapEnd)/RATE;
const wav=encodePcm16({rate:RATE,channels:1,frames:length,sample:i=>{
 if(!voiced(i))return .03*Math.sin(i*i*.071)+.045*Math.sin(i*2.981);
 const p=phaseAt(i);return .18*(Math.sin(p)+.24*Math.sin(2*p)-.07*Math.sin(3*p));
}});
const digest=createHash('sha256').update(wav).digest('hex'),pcm=readPcmWav(wav),actualAnalyzer=!!process.argv[2];
const analytic={version:ANALYSIS_VERSION,sourceSha256:digest,rate:RATE,samples:length,hopMs:10,
 frames:Array.from({length:Math.ceil(length/HOP)},(_,k)=>[voiced(k*HOP)?hz(k*HOP):0,-.24,.24,.12])};
// Analyze once, before chromium can start playback; there is no request from
// the graph or script that can invoke the executable.
const analysis=actualAnalyzer?JSON.parse((await createAnalysisService(path.resolve(process.argv[2])).analyze(wav)).body):analytic;
assert.equal(analysis.sourceSha256,digest);
const f32=Buffer.alloc(length*4);for(let i=0;i<length;i++)f32.writeFloatLE(pcm.sample(i),i*4);
assert.ok(prepareCycles(Float32Array.from({length},(_,i)=>pcm.sample(i)),analysis.frames).marks.length>300);
const capture=`
 class Capture extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new Float32Array(1024);this.n=0;
   this.port.onmessage=()=>{const pcm=this.buffer.slice(0,this.n);if(pcm.length)this.port.postMessage({frame:this.from,pcm},[pcm.buffer]);this.n=0;this.port.postMessage({flushed:true});};
  }
  process(input){const x=input[0]?.[0];if(!x)return true;if(!this.n)this.from=currentFrame;
   this.buffer.set(x,this.n);this.n+=x.length;
   if(this.n===1024){this.port.postMessage({frame:this.from,pcm:this.buffer},[this.buffer.buffer]);this.buffer=new Float32Array(1024);this.n=0;}return true;
  }
 }
 registerProcessor('fixture-capture',Capture);`;
const server=createServer(async(req,res)=>{
 const name=new URL(req.url,'http://127.0.0.1').pathname;
 if(name==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<button id=play>Play</button><div id=control style="width:200px;height:100px">Drift fixture</div>');}
 if(name==='/fixture.f32'){res.writeHead(200,{'Content-Type':'application/octet-stream'});return res.end(f32);}
 if(name==='/fixture-analysis.json'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(analysis));}
 if(name==='/capture.mjs'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(capture);}
 if(!/^\/(?:src\/[a-z-]+\.js|research\/live-audio\/cycle-preview-(?:worklet|core)\.mjs)$/.test(name)){res.writeHead(404);return res.end();}
 try{const data=await readFile(path.join(root,name));res.writeHead(200,{'Content-Type':'text/javascript'});res.end(data);}
 catch{res.writeHead(404);res.end();}
});
let browser;
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(async({baseHz})=>{
  const {prepareCycles,RATE,HOP}=await import('/research/live-audio/cycle-preview-core.mjs');
  const {createLivePitchControls}=await import('/src/vocal-live-pitch.js');
  const {pitchDragEdits,pitchDragDelta}=await import('/src/vocal-tuning.js');
  const [source,analysis]=await Promise.all([fetch('/fixture.f32').then(r=>r.arrayBuffer()).then(x=>new Float32Array(x)),fetch('/fixture-analysis.json').then(r=>r.json())]);
  const length=source.length,gapStart=Math.floor(RATE*2.25),gapEnd=Math.floor(RATE*2.60);
  const hz=i=>i<gapStart?baseHz*Math.pow(2,140*i/RATE/1200):baseHz*196/220;
  const count=analysis.frames.length;
  const plan={duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:0,duration:2112,tone:57,lyric:'아'},{position:2496,duration:1344,tone:55,lyric:'오'}]};
  const control=createLivePitchControls({analysis,plan,sourceSha256:analysis.sourceSha256});
  const prepared=prepareCycles(source,analysis.frames),context=new AudioContext({sampleRate:RATE,latencyHint:'interactive'});
  await Promise.all([context.audioWorklet.addModule('/research/live-audio/cycle-preview-worklet.mjs'),context.audioWorklet.addModule('/capture.mjs')]);
  const engine=new AudioWorkletNode(context,'jwoo-cycle-research',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{prepared}});
  const tap=new AudioWorkletNode(context,'fixture-capture',{numberOfInputs:1,numberOfOutputs:1});
  engine.connect(tap);tap.connect(context.destination);
  const recorded=[],observed=[];let flush,begin=null,missing=false,result=null,revision=0,held=false,gesture=null,released=null,undo=null,pressAt=0,base=[];
  tap.port.onmessage=({data:{frame,pcm,flushed}})=>{if(flushed){flush?.();return;}begin??=frame;if(frame!==begin+recorded.length)missing=true;for(const v of pcm)recorded.push(v);};
  engine.port.onmessage=({data:m})=>{observed.push(m);if(m.type==='done')result=m;};
  function apply(edit){
   const r=++revision;control.update(r,edit);
   const ratios=new Float32Array(count),wet=new Float32Array(count);
   for(let j=0;j<count;j+=128){
    const p=control.window(j,Math.min(128,count-j));
    for(let n=0;n<p.cents.length;n++)ratios[j+n]=Math.pow(2,p.cents[n]/1200);
    wet.set(p.wet,j);
   }
   engine.port.postMessage({type:'edit',revision:r,ratios,wet},[ratios.buffer,wet.buffer]);
  }
  document.querySelector('#play').onclick=async()=>{await context.resume();engine.port.postMessage({type:'start'});};
  const surface=document.querySelector('#control');
  surface.onpointerdown=e=>{held=true;pressAt=e.clientY;surface.setPointerCapture(e.pointerId);};
  surface.onpointermove=e=>{if(!held)return;gesture=Math.round(context.currentTime*RATE);base=pitchDragEdits([], [0],'drift',pitchDragDelta('drift',(pressAt-e.clientY)/30),2);apply(base);};
  surface.onpointerup=()=>{held=false;released=Math.round(context.currentTime*RATE);}; // commit the already-heard revision
  window.fixture={
   now:()=>context.currentTime,done:()=>!!result,
   flush:()=>new Promise(r=>{flush=r;tap.port.postMessage({type:'flush'});}),
   undo(){undo=Math.round(context.currentTime*RATE);apply([]);},
   finish(){
    const lead=recorded.findIndex(v=>Math.abs(v)>.001)-1;
    const first=begin+lead,loc=frame=>frame-first;
    let change=null;
    for(let i=Math.max(0,loc(gesture));i<loc(released)-8;i++){
     let different=true;for(let j=0;j<8;j++)if(Math.abs(recorded[lead+i+j]-source[i+j])<.001){different=false;break;}
     if(different){change=i;break;}
    }
    function medianPitch(start,n=1536){
     const roots=[];for(let i=start+lead;i<start+lead+n;i++)if(recorded[i-1]<=0&&recorded[i]>0)roots.push(i-1-recorded[i-1]/(recorded[i]-recorded[i-1]));
     const periods=roots.slice(1).map((x,k)=>x-roots[k]).sort((a,b)=>a-b);return RATE/periods[periods.length>>1];
    }
    let exactGap=true,drySecond=true,quiet=0,jump=0,undoJump=0;
    for(let i=gapStart;i<gapEnd;i++)if(recorded[lead+i]!==source[i])exactGap=false;
    for(let i=gapEnd;i<length;i++)if(recorded[lead+i]!==source[i])drySecond=false;
    for(let i=loc(gesture);i<loc(undo);i+=128){
     let peak=0;for(let j=i;j<i+128;j++){peak=Math.max(peak,Math.abs(recorded[lead+j]));jump=Math.max(jump,Math.abs(recorded[lead+j]-recorded[lead+j-1]));}
     if(peak<.02)quiet++;
    }
    for(let i=Math.max(1,loc(undo)-128);i<loc(undo)+512;i++)undoJump=Math.max(undoJump,Math.abs(recorded[lead+i]-recorded[lead+i-1]));
    const expected=medianPitch(Math.max(loc(gesture)+6200,0)),continued=medianPitch(loc(released)+4000),undone=medianPitch(loc(undo)+6500);
    let settledMs=null;const span=baseHz<160?1280:1024;
    for(let i=change??0;change!==null&&i<change+2400;i+=128){
     const firstHz=medianPitch(i,span),nextHz=medianPitch(i+128,span);
     if([firstHz,nextHz].every(f=>Math.abs(1200*Math.log2(f/expected))<15)){settledMs=(first+i+128+span-gesture)/48;break;}
    }
    return {edit:base[0]?.edit?.drift,baseHz,settledMs,changeMs:change===null?null:(first+change-gesture)/48,expected,continued,undone,dryUndoHz:hz(loc(undo)+7268),exactGap,drySecond,quiet,jump,undoJump,done:result,missing,marks:prepared.marks.length,observed};
   }
  };
 },{baseHz});
 await page.locator('#play').click();await page.waitForFunction(()=>fixture.now()>.72,null,{timeout:5000,polling:50});
 if(process.env.JWOO_MAIN_STALL==='1')await page.evaluate(()=>{const t=performance.now()+75;while(performance.now()<t){/* local fixture stress */}});
 const box=await page.locator('#control').boundingBox();
 await page.mouse.move(box.x+30,box.y+20);await page.mouse.down();await page.mouse.move(box.x+30,box.y+80);
 await page.waitForTimeout(350);await page.mouse.up();await page.waitForTimeout(270);await page.evaluate(()=>fixture.undo());
 await page.waitForFunction(()=>fixture.done(),null,{timeout:7000,polling:70});await page.waitForTimeout(85);await page.evaluate(()=>fixture.flush());
 const r=await page.evaluate(()=>fixture.finish());
 console.log(JSON.stringify({...r,actualAnalyzer,softwareGraphOnly:true,physicalLatencyMeasured:false}));
 assert.deepEqual(errors,[]);assert.equal(r.edit,0);assert.ok(!r.missing);assert.equal(r.done.samples,192017);
 assert.equal(r.done.missing,0);assert.ok(r.done.active>20000);
 assert.equal(r.exactGap,true);assert.equal(r.drySecond,true);assert.equal(r.quiet,0);
 assert.ok(r.jump<.052&&r.undoJump<.052);
 assert.ok(r.changeMs>=0&&r.changeMs<27);assert.ok(r.settledMs!==null&&r.settledMs<55);
 assert.ok(Math.abs(1200*Math.log2(r.expected/baseHz)-154)<30);
 assert.ok(Math.abs(1200*Math.log2(r.continued/r.expected))<17);
 assert.ok(Math.abs(1200*Math.log2(r.undone/r.dryUndoHz))<17);
}finally{await browser?.close();server.close();}
