// Local service wall time; excludes HTTP, decode/play scheduling, output device.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createAnalysisService} from '../../vocal-engine/analysis-service.mjs';
import {tuneWav} from '../../vocal-engine/tuning-service.mjs';
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
import {TUNING_VERSION} from '../../src/vocal-tuning.js';
const executable=process.argv[2];if(!executable)throw Error('Pass the baseline native binary');
const bin=path.resolve(executable),analyzer=createAnalysisService(bin),rate=48000;
const hash=x=>createHash('sha256').update(x).digest('hex');
const timing=async fn=>{const started=performance.now();const value=await fn();return {value,ms:+(performance.now()-started).toFixed(1)};};
for(const seconds of [3,30]){
 let phase=0;
 const wav=Buffer.from(encodePcm16({rate,channels:1,frames:seconds*rate,sample:i=>{
  const t=i/rate,cents=25*Math.sin(t*2)+20*Math.sin(t*2*Math.PI*4);phase+=2*Math.PI*220*2**(cents/1200)/rate;
  return .13*Math.sin(phase)+.015*Math.sin(phase*2);
 }}));
 const source=hash(wav),plan={duration:seconds*960,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:1920,tone:57,lyric:'아'}]};
 const detect=await timing(()=>analyzer.analyze(wav));
 const measurements=[];
 for(const drift of [0,150,25]){
  const tuned=await timing(()=>tuneWav(bin,analyzer,{bytes:wav,meta:{version:TUNING_VERSION,sourceSha256:source,plan,edits:[{index:0,edit:{drift}}]}}));
  const analysis=await timing(()=>analyzer.analyze(tuned.value));
  const result=JSON.parse(analysis.value.body);
  assert.equal(result.sourceSha256,hash(tuned.value));assert.equal(hash(wav),source);
  assert.equal(readPcmWav(tuned.value).frames,rate*seconds);assert.notEqual(hash(tuned.value),source);
  measurements.push({drift,serviceTuneMs:tuned.ms,outputAnalyzeMs:analysis.ms});
 }
 console.log(JSON.stringify({seconds,rate,initialAnalysisMs:detect.ms,measurements,physicalLatencyMeasured:false}));
}
