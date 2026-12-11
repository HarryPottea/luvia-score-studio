// Check PCM from the actual export/analyzer and prepared Wasm on the exact
// same source. An optional independently authorized archival recording is
// used locally; never bundle audio with code.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createAnalysisService} from '../../vocal-engine/analysis-service.mjs';
import {createWorldPreparedService} from '../../vocal-engine/world-prepared-service.mjs';
import {tuneWav} from '../../vocal-engine/tuning-service.mjs';
import {readPcmWav,encodePcm16} from '../../src/vocal-workflow.js';
import {TUNING_VERSION} from '../../src/vocal-tuning.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../../src/vocal-live-pitch.js';
import {createWorldWasmRenderer} from './world-wasm-core.mjs';
const [native,dir,archivalPath]=process.argv.slice(2);
if(!native||!dir)throw Error('Usage: <native analyzer> <prepared build directory> [authorized archived WAV]');
const rate=48000,analyzer=createAnalysisService(resolve(native)),packer=createWorldPreparedService(resolve(join(dir,'pack-world-features')));
const wasm=await WebAssembly.compile(await readFile(join(dir,'jwoo-world-research.wasm')));
const base=encodePcm16({rate,channels:1,frames:3*rate,sample:i=>{
 const t=i/rate;
 if(t<.16||(t>2.64&&t<2.86))return .035*Math.sin(i*i*.007);
 const p=2*Math.PI*220*t;return .11*Math.sin(p)+.035*Math.sin(2*p);
}});
const hash=b=>createHash('sha256').update(b).digest('hex'),ranges=[42,78];
function Hz(samples){
 const ix=[];for(let i=1;i<samples.length;i++)if(samples[i-1]<=0&&samples[i]>0)ix.push(i);
 return (ix.length-1)*rate/(ix.at(-1)-ix[0]);
}
async function run(bytes,label,note){
 const pcm=readPcmWav(bytes),sha=hash(bytes);
 assert.equal(pcm.rate,rate);assert.equal(pcm.channels,1);assert.equal(pcm.bits,16);
 const plan={duration:Math.floor(pcm.seconds*960),tempos:[{position:0,bpm:120}],notes:[note]};
 const [l,r]=ranges.map(p=>(note.position+note.duration*p/100)/960);
 const edits=[{index:0,edit:{dspRange:ranges,center:200}}];
 const make=edits=>({meta:{version:TUNING_VERSION,sourceSha256:sha,plan,edits},bytes});
 const noPitch=await tuneWav(resolve(native),analyzer,make([{index:0,edit:{dspRange:ranges}}]));
 assert.deepEqual(noPitch,bytes,'range metadata alone must not alter the original file');
 const offline=readPcmWav(await tuneWav(resolve(native),analyzer,make(edits)));
 const prepared=await packer.prepare(bytes,sha),b=prepared.packed;
 const engine=createWorldWasmRenderer(wasm,b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
 const analysis=JSON.parse((await analyzer.analyze(bytes)).body);
 const live=createLivePitchControls({analysis,plan,sourceSha256:sha});
 assert.ok(live.update(1,edits));
 const n=analysis.frames.length,cents=new Float32Array(n),wet=new Float32Array(n);
 for(let i=0;i<n;i+=MAX_LIVE_PITCH_FRAMES){const w=live.window(i,Math.min(MAX_LIVE_PITCH_FRAMES,n-i));cents.set(w.cents,i);wet.set(w.wet,i);}
 assert.ok(engine.edit(1,0,cents,wet));
 const block=new Float32Array(128),audio=new Float32Array(pcm.frames);
 let at=0;
 try{
  for(;;){const count=engine.render(block);assert.ok(count>=0);if(!count)break;audio.set(block.subarray(0,count),at);at+=count;}
 }finally{engine.close();}
 assert.equal(at,pcm.frames);assert.equal(offline.frames,pcm.frames);
 let dry=0,liveChanges=0,exportChanges=0;
 for(let i=0;i<pcm.frames;i++){
  const original=pcm.sample(i);
  if(i/rate<l||i/rate>=r){
   assert.equal(audio[i],original,'prepared dry region mismatch at '+i);
   assert.equal(offline.sample(i),original,'export dry region mismatch at '+i);dry++;
  }else{
   if(Math.abs(audio[i]-original)>.001)liveChanges++;
   if(Math.abs(offline.sample(i)-original)>.001)exportChanges++;
  }
 }
 assert.ok(dry>0&&liveChanges>1000&&exportChanges>1000);
 if(label==='synth'){
  const a=Math.round((l+.12)*rate),z=Math.round((r-.12)*rate);
  const expected=220*2**(200/1200);
  for(const hz of [Hz(audio.subarray(a,z)),Hz(Array.from({length:z-a},(_,i)=>offline.sample(a+i)))])
   assert.ok(Math.abs(1200*Math.log2(hz/expected))<25,hz);
 }
 console.log(JSON.stringify({label,sourceSha256:sha,guardedBoundsSeconds:[l,r],drySamplesExact:dry,liveChanges,exportChanges,physicalLatencyMeasured:false,listeningTest:false}));
}
try{
 await run(Buffer.from(base),'synth',{position:0,duration:2880,tone:57,lyric:'빛'});
 if(archivalPath)await run(await readFile(archivalPath),'archival-sung-material',{position:1478,duration:471,tone:62,lyric:'아'});
}finally{packer.close();}
