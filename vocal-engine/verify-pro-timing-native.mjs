// Deterministic native Signalsmith regression. Tests actual DSP samples, not
// a licensed voice model, perceptual quality, or physical-device acceptance.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createTimingService} from './timing-service.mjs';
import {encodePcm16,readPcmWav} from '../src/vocal-workflow.js';
import {TIMING_VERSION,initialSegments,splitSegment,mergeSegments,validateTiming} from '../src/vocal-timing.js';

const executable=process.argv[2];
if(!executable)throw Error('Usage: node vocal-engine/verify-pro-timing-native.mjs /path/to/jwoo_world_analysis');
const service=createTimingService(path.resolve(executable)),rate=16000,frames=rate*4;
const hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=Buffer.from(encodePcm16({rate,channels:1,frames,sample:i=>{
 const t=i/rate;return t>=.5&&t<1.5?.18*Math.sin(2*Math.PI*220*t)+.04*Math.sin(2*Math.PI*440*t):
   t>=2.5&&t<3?.09*Math.sin(2*Math.PI*330*t):0;
}}));
const sourceSha256=hash(bytes),plan={duration:3840,tempos:[{position:0,bpm:120}],notes:[
 {position:480,duration:960,tone:57,lyric:'아'},{position:2400,duration:480,tone:64,lyric:'이'}
]};
const base=initialSegments(plan,rate,frames);
const request=segments=>service.transform({bytes,meta:{version:TIMING_VERSION,sourceSha256,plan,segments}});
assert.deepEqual((await request(base)).wav,bytes);
const cut=splitSegment(base,0,rate,rate);
assert.equal(cut.length,3);assert.deepEqual(mergeSegments(cut,0),base);assert.deepEqual((await request(cut)).wav,bytes);
const stretched=validateTiming([{...base[0],at:Math.round(.7*rate),length:Math.round(1.18*rate)},base[1]],plan,rate,frames);
const result=await request(stretched),repeat=await request(stretched),input=readPcmWav(bytes),out=readPcmWav(result.wav);
assert.equal(out.frames,frames);assert.equal(out.rate,rate);
assert.equal(result.misses,1);assert.equal(repeat.hits,1);assert.deepEqual(repeat.wav,result.wav);
assert.notEqual(hash(result.wav),sourceSha256);assert.equal(hash(bytes),sourceSha256);
for(let i=0;i<frames;i++)if(i<.5*rate||i>=Math.round(1.88*rate))assert.equal(out.sample(i),input.sample(i));
const rms=(p,a,b)=>Math.sqrt(Array.from({length:b-a},(_,i)=>p.sample(a+i)**2).reduce((s,v)=>s+v,0)/(b-a));
assert.ok(rms(out,Math.round(1.65*rate),Math.round(1.75*rate))>.04);
assert.equal(rms(input,Math.round(1.65*rate),Math.round(1.75*rate)),0);
await assert.rejects(request([{...stretched[0],at:2*rate},stretched[1]]),/겹칩니다/);
console.log('PASS_PRO_TIMING_NATIVE_GENERATED_WAV '+JSON.stringify({platform:process.platform,arch:process.arch,frames,sourceSha256,editedSha256:hash(result.wav),splitMergeNeutral:true,stretchCache:true,untouchedSamplesExact:true,voiceModel:false}));
