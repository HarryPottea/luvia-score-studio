// Research only: compare short authorized mono vowel/singing clips against
// the existing offline WORLD export. Never copy the fixture into the repo.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {CyclePreview,prepareCycles,RATE,HOP} from './cycle-preview-core.mjs';
import {createWorldWasmRenderer} from './world-wasm-core.mjs';
import {createAnalysisService} from '../../vocal-engine/analysis-service.mjs';
import {tuneWav} from '../../vocal-engine/tuning-service.mjs';
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../../src/vocal-live-pitch.js';
import {TUNING_VERSION} from '../../src/vocal-tuning.js';

const [name,inputName]=process.argv.slice(2);
if(!name||!inputName)throw Error('Usage: node compare-cycle-voice.mjs <WORLD native analyzer> <authorized mono 48 kHz PCM16 WAV>');
const executable=resolve(name),bytes=await readFile(inputName),sourceWav=readPcmWav(bytes);
assert.ok(sourceWav.format===1&&sourceWav.bits===16&&sourceWav.channels===1&&sourceWav.rate===RATE&&sourceWav.frames<=12*RATE);
const source=Float32Array.from({length:sourceWav.frames},(_,i)=>sourceWav.sample(i));
const sha=x=>createHash('sha256').update(x).digest('hex');
const sourceSha256=sha(bytes),analyzer=createAnalysisService(executable);
const analyze=async wav=>JSON.parse((await analyzer.analyze(wav)).body);
const input=await analyze(bytes),prepared=prepareCycles(source,input.frames);
const totalTicks=Math.floor(source.length/RATE*960),sampleWindow=process.env.JWOO_COMPARE_NOTE_MS;
const windowMatch=sampleWindow?.match(/^(\d{1,5}):(\d{1,5})$/);
if(sampleWindow&&!windowMatch)throw Error('JWOO_COMPARE_NOTE_MS expects start:end milliseconds');
const [first,last]=windowMatch?windowMatch.slice(1).map(x=>Math.round(Number(x)*.96)):[0,totalTicks];
if(last<=first||last>totalTicks||last-first<92)throw Error('Invalid analysis note window');
const plan={duration:totalTicks,tempos:[{position:0,bpm:120}],notes:[{position:first,duration:last-first,tone:57,lyric:'아'}]};
const round=x=>Number.isFinite(x)?+x.toFixed(2):null;
const p95=x=>x.length?x.sort((a,b)=>a-b)[Math.ceil(x.length*.95)-1]:NaN;
const scale=(v,ref)=>1200*Math.log2(v/ref);
const rms=(x,a,b)=>Math.sqrt(x.subarray(a,b).reduce((s,v)=>s+v*v,0)/(b-a));
const windowSize=1920;
function centroid(buf,mid){
 const bands=[];
 for(let f=300;f<=4500;f+=50){
  let a=0,b=0;
  for(let n=0;n<windowSize;n+=4){
   const v=buf[mid-windowSize/2+n]*(.5-.5*Math.cos(2*Math.PI*n/windowSize));
   const p=2*Math.PI*f*n/RATE;a+=v*Math.cos(p);b+=v*Math.sin(p);
  }
  bands.push([f,a*a+b*b]);
 }
 return bands.reduce((s,[f,p])=>s+f*p,0)/bands.reduce((s,[,p])=>s+p,0);
}
function metrics(out,analysis,ratios,wet){
 let missingPitch=0,bypassChanges=0,transitions=0;
 const pitchErrors=[],spectralDeltas=[],levelDeltas=[],boundaryJumps=[];
 for(let i=1;i<out.length;i++){
  const frame=Math.floor(i/HOP);
  if(!wet[frame]&&out[i]!==source[i])bypassChanges++;
  if(i%HOP===0&&!!wet[frame]!==!!wet[frame-1]){
   transitions++;
   boundaryJumps.push(Math.abs(out[i]-out[i-1])-Math.abs(source[i]-source[i-1]));
  }
 }
 for(let i=3;i<input.frames.length-3;i++){
  const mid=i*HOP;
  if(!wet.subarray(i-2,i+3).every(v=>v>.98))continue;
  const observed=analysis.frames[i][0];
  if(observed>0)pitchErrors.push(Math.abs(scale(observed,input.frames[i][0]*ratios[i])));
  else missingPitch++;
  if(i%5===0){
   const base=centroid(source,mid),newValue=centroid(out,mid);
   spectralDeltas.push(Math.abs(newValue-base));
   levelDeltas.push(Math.abs(20*Math.log10(rms(out,mid-960,mid+960)/rms(source,mid-960,mid+960))));
  }
 }
 return {pitchFrames:pitchErrors.length,missingPitch,p95AbsPitchErrorCents:round(p95(pitchErrors)),bypassChanges,transitions,
   maxAddedBoundaryJump:round(Math.max(0,...boundaryJumps)),p95AbsVoicedCentroidDeltaHz:round(p95(spectralDeltas)),
   p95AbsRmsDeltaDb:round(p95(levelDeltas))};
}
let wasmAssets;
if(process.env.JWOO_WASM_FIXTURE_DIR){
 const root=resolve(process.env.JWOO_WASM_FIXTURE_DIR),temp=await mkdtemp(join(tmpdir(),'jwoo-wasm-compare-'));
 try{
  const raw=Buffer.alloc(source.length*4);
  for(let i=0;i<source.length;i++)raw.writeFloatLE(source[i],i*4);
  const input=join(temp,'source.f32'),output=join(temp,'prepared.bin');
  await writeFile(input,raw);
  await promisify(execFile)(join(root,'pack-world-features'),[input,output],{timeout:120000});
  const data=await readFile(output);
  wasmAssets={m:await WebAssembly.compile(await readFile(join(root,'jwoo-world-research.wasm'))),
   prepared:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)};
 }finally{await rm(temp,{recursive:true,force:true});}
}
const results=[];
for(const center of [-300,-100,100,300]){
 const edits=[{index:0,edit:{center}}],model=createLivePitchControls({analysis:input,plan,sourceSha256});
 assert.ok(model.update(1,edits));
 const length=input.frames.length,ratios=new Float32Array(length),wet=new Float32Array(length);
 for(let i=0;i<length;i+=MAX_LIVE_PITCH_FRAMES){
  const w=model.window(i,Math.min(MAX_LIVE_PITCH_FRAMES,length-i));wet.set(w.wet,i);
  for(let j=0;j<w.cents.length;j++)ratios[i+j]=2**(w.cents[j]/1200);
 }
 const player=new CyclePreview(prepared),out=new Float32Array(source.length);
 assert.equal(player.update(1,ratios,wet),true);
 for(let i=0;i<out.length;i+=128)player.render(out.subarray(i,i+128));
 assert.ok(out.every(Number.isFinite)&&player.position===source.length);
 const encode=x=>encodePcm16({rate:RATE,channels:1,frames:x.length,sample:i=>x[i]});
 const cycle=metrics(out,await analyze(encode(out)),ratios,wet);
 const offlineWav=await tuneWav(executable,analyzer,{bytes,meta:{version:TUNING_VERSION,plan,edits,sourceSha256}}),offlinePcm=readPcmWav(offlineWav);
 const offline=metrics(Float32Array.from({length:source.length},(_,i)=>offlinePcm.sample(i)),await analyze(offlineWav),ratios,wet);
 assert.ok(cycle.pitchFrames>5&&offline.pitchFrames>5,'source needs stable voiced material');
 assert.equal(cycle.bypassChanges,0,'cycle changed a dry frame');
 let worldWasm;
 if(wasmAssets){
  const preview=createWorldWasmRenderer(wasmAssets.m,wasmAssets.prepared);
  try{
   const cents=Float32Array.from(ratios,v=>1200*Math.log2(v));
   assert.equal(preview.edit(1,0,cents,wet),true);
   const block=new Float32Array(128),pcm=new Float32Array(source.length);
   const time=[];
   let i=0;
   for(;;){
    const start=performance.now(),n=preview.render(block);
    time.push(performance.now()-start);assert.ok(n>=0);
    if(!n)break;
    pcm.set(block.subarray(0,n),i);i+=n;
   }
   assert.equal(i,source.length);
   worldWasm={...metrics(pcm,await analyze(encode(pcm)),ratios,wet),cpuBlockP95Ms:round(p95(time))};
   assert.equal(worldWasm.bypassChanges,0);
  }finally{preview.close();}
 }
 results.push({center,cycle:{...cycle,uncoveredWetSamples:player.missing},offline,...(worldWasm?{worldWasm}:{})});
}
assert.equal(sha(await readFile(inputName)),sourceSha256,'fixture was modified');
console.log(JSON.stringify({sourceSha256,duration:sourceWav.seconds,noteWindowTicks:[first,last],physicalOutputMeasured:false,listeningTest:false,results},null,2));
