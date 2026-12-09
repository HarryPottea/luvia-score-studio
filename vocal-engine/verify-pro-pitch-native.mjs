// Actual Linux WORLD execution, deterministic generated voiced PCM input.
// This does not validate a licensed voice model or human listening.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createAnalysisService} from './analysis-service.mjs';
import {tuneWav} from './tuning-service.mjs';
import {encodePcm16,readPcmWav} from '../src/vocal-workflow.js';
import {midiFromHz} from '../src/vocal-analysis.js';
import {TUNING_VERSION} from '../src/vocal-tuning.js';

const executable=process.argv[2];
if(!executable)throw Error('Usage: node vocal-engine/verify-pro-pitch-native.mjs /path/to/jwoo_world_analysis');
const bin=path.resolve(executable),analysis=createAnalysisService(bin),sampleRate=16000;
const digest=b=>createHash('sha256').update(b).digest('hex');
let phase=0;
const wav=Buffer.from(encodePcm16({rate:sampleRate,channels:1,frames:sampleRate*4,sample:i=>{
 const t=i/sampleRate,cents=40*(t-2)+35*Math.sin(2*Math.PI*4*t);
 phase+=2*Math.PI*220*2**(cents/1200)/sampleRate;return t>=.5&&t<3.5?.12*Math.sin(phase)+.06*Math.sin(2*phase):0;
}}));
const sha=digest(wav),plan={duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:2880,tone:57,lyric:'아'}]};
const meta={version:TUNING_VERSION,sourceSha256:sha,plan};
const stats=async bytes=>{
 const a=JSON.parse((await analysis.analyze(bytes)).body);assert.equal(a.sourceSha256,digest(bytes));
 const v=a.frames.map(([hz],i)=>[i,hz?100*midiFromHz(hz):null]).slice(80,320).filter(([,p])=>p!==null);
 assert.ok(v.length>150);
 const mt=v.reduce((s,[t])=>s+t,0)/v.length,mp=v.reduce((s,[,p])=>s+p,0)/v.length;
 const slope=v.reduce((s,[t,p])=>s+(t-mt)*(p-mp),0)/v.reduce((s,[t])=>s+(t-mt)**2,0);
 const rms=Math.sqrt(v.reduce((s,[t,p])=>s+(p-mp-slope*(t-mt))**2,0)/v.length);
 return {slope,rms,mean:mp};
};
const source=readPcmWav(wav),baseline=await stats(wav);
assert.ok(baseline.rms>15&&Math.abs(baseline.slope)>.2);
assert.deepEqual(await tuneWav(bin,analysis,{meta:{...meta,edits:[]},bytes:wav}),wav);
const results={baseline};
for(const [k,v] of [['center',100],['drift',0],['modulation',0]]){
 const out=Buffer.from(await tuneWav(bin,analysis,{meta:{...meta,edits:[{index:0,edit:{[k]:v,gain:-6}}]},bytes:wav}));
 assert.notEqual(digest(out),sha);assert.equal(digest(wav),sha);
 const p=readPcmWav(out);assert.equal(p.frames,source.frames);assert.equal(p.rate,source.rate);
 for(let i=0;i<p.frames;i++)if(i<.47*sampleRate||i>3.53*sampleRate)assert.equal(p.sample(i),source.sample(i));
 results[k]=await stats(out);
}
assert.ok(Math.abs(results.center.mean-baseline.mean-100)<15,JSON.stringify(results));
assert.ok(Math.abs(results.drift.slope)<Math.abs(baseline.slope)*.45,JSON.stringify(results));
assert.ok(results.modulation.rms<baseline.rms*.45,JSON.stringify(results));
console.log('PASS_PRO_PITCH_NATIVE_GENERATED_WAV '+JSON.stringify({platform:process.platform,arch:process.arch,...results,immutableSource:sha,voiceModel:false,humanListening:false}));
