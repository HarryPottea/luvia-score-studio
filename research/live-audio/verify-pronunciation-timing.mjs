// Optional real native DSP verification (no voice models, media, or hardware required).
// Usage: node research/live-audio/verify-pronunciation-timing.mjs <absolute analyzer> [PCM16 mono WAV]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createTimingService} from '../../vocal-engine/timing-service.mjs';
import {initialSegments,TIMING_VERSION} from '../../src/vocal-timing.js';
import {encodePcm16,readPcmWav} from '../../src/vocal-workflow.js';
const [exe,file]=process.argv.slice(2);if(!exe)throw Error('Analyzer executable required');
const rate=48000,hash=b=>createHash('sha256').update(b).digest('hex');
const plan={duration:3840,track:'main',tempos:[{position:0,bpm:120}],notes:[{position:960,duration:960,tone:60,lyric:'빛'}]};
const service=createTimingService(resolve(exe)),cases=[];
for(const bytes of [encodePcm16({rate,channels:1,frames:rate*4,sample:i=>.24*Math.sin(i*.04)+.08*Math.sin(i*.097)}),...(file?[await readFile(file)]:[])]){
 const input=readPcmWav(bytes);assert.equal(input.rate,rate);
 const before=hash(bytes),[base]=initialSegments(plan,rate,input.frames),protectHead=Math.round(rate*.12),protectTail=Math.round(rate*.17);
 const apply=(segments)=>service.transform({bytes,meta:{sourceSha256:before,version:TIMING_VERSION,plan,segments}});
 const identity={...base,protectHead,protectTail};
 assert.equal(hash((await apply([identity])).wav),before);
 for(const [shift,isLong] of [[0,true],[-rate*.1,false],[rate*.06,true]]){
  const s={...identity,at:base.at+shift,length:base.length+Math.round(rate*(isLong?.11:-.10))};
  const r=await apply([s]);assert.equal(r.misses,isLong&&shift!==0?0:1);const w=readPcmWav(r.wav);
  assert.equal(w.frames,input.frames);assert.equal(w.rate,rate);assert.notEqual(hash(r.wav),before);
  for(let i=0;i<protectHead;i++)assert.equal(w.sample(s.at+i),input.sample(base.start+i),`head ${i}`);
  for(let i=0;i<protectTail;i++)assert.equal(w.sample(s.at+s.length-protectTail+i),input.sample(base.end-protectTail+i),`tail ${i}`);
  let middleChanged=0;for(let i=protectHead;i<Math.min(s.length,base.length)-protectTail;i++)if(w.sample(s.at+i)!==input.sample(base.start+i))middleChanged++;
  assert.ok(middleChanged>rate*.02);
  for(let i=0;i<input.frames;i++)if((i<base.start||i>=base.end)&&(i<s.at||i>=s.at+s.length))assert.equal(w.sample(i),input.sample(i),`outside ${i}`);
  if(!isLong)for(let i=s.at+s.length;i<base.end;i++)assert.equal(w.sample(i),0,`discarded original tail ${i}`);
  const again=await apply([s]);assert.equal(again.hits,1);assert.equal(hash(again.wav),hash(r.wav));
  cases.push({shift,isLong,headExact:protectHead,tailExact:protectTail,middleChanged});
 }
 assert.equal(hash(bytes),before);
}
console.log(JSON.stringify({cases,hardware:false,humanListening:false},null,2));
