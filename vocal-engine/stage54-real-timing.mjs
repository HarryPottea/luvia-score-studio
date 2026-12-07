import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {STYLES,validatePlan} from '../src/vocal-core.js';
import {readPcmWav,encodePcm16} from '../src/vocal-workflow.js';
import {initialSegments,splitSegment,mergeSegments,timingGuard,timingBody} from '../src/vocal-timing.js';
import {encodeTuneRequest} from '../src/vocal-tuning.js';
import {validateAnalysis,midiFromHz} from '../src/vocal-analysis.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const median=a=>{assert.ok(a.length>5);return [...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];};
function pitch(obs,l,r){return median(obs.frames.slice(Math.ceil(l*100),Math.floor(r*100)).filter(x=>x[0]).map(x=>100*midiFromHz(x[0])));}
function sameOutside(a,b,regions){const x=readPcmWav(a),y=readPcmWav(b);let count=0;for(let i=0;i<x.frames;i++){if(regions.some(([l,r])=>i>=l&&i<r))continue;assert.equal(y.sample(i),x.sample(i),'untouched PCM differs');count++;}assert.ok(count>0);}
export async function verifyActualTiming({req,host,key,origin,models}){
 assert.equal(process.env.CI,'true');assert.equal(models.length,2);assert.equal((await (await req('/health')).json()).audioTiming,true);
 const post=(route,body,type,token=key,from=origin)=>fetch(host+route,{method:'POST',headers:{Origin:from,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':type},body,signal:AbortSignal.timeout(135000)});
 async function analyze(bytes){const r=await post('/analyze',bytes,'audio/wav');assert.equal(r.status,200);const a=validateAnalysis(await r.json());assert.equal(a.sourceSha256,sha(bytes));return a;}
 async function timing(bytes,plan,segments){const h=sha(bytes),before=performance.now(),r=await post('/timing',timingBody(bytes,h,plan,segments),'application/octet-stream');if(!r.ok)throw Error('timing '+r.status+' '+await r.text());const wav=Buffer.from(await r.arrayBuffer()),a=readPcmWav(bytes),b=readPcmWav(wav);assert.equal(a.frames,b.frames);assert.equal(a.rate,b.rate);assert.equal(b.bits,16);assert.equal(b.channels,1);assert.equal(sha(bytes),h);return {wav,hits:Number(r.headers.get('X-JWOO-Timing-Hits')),misses:Number(r.headers.get('X-JWOO-Timing-Misses')),ms:performance.now()-before};}
 const rate=16000,plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:960,tone:57,lyric:'아'}]});
 const wave=encodePcm16({rate,channels:1,frames:rate*4,sample:i=>i>=rate*.5&&i<rate*1.5?.12*Math.sin(2*Math.PI*220*i/rate):0}),base=initialSegments(plan,rate,rate*4);
 const body=timingBody(wave,sha(wave),plan,base);
 assert.equal((await post('/timing',body,'application/octet-stream',null)).status,401);assert.equal((await post('/timing',body,'application/octet-stream',key,'https://untrusted.invalid')).status,403);assert.equal((await post('/timing',body,'audio/wav')).status,415);
 assert.equal((await post('/timing',timingBody(wave,'a'.repeat(64),plan,base),'application/octet-stream')).status,422);
 assert.equal((await post('/timing',timingBody(wave,sha(wave),plan,[{...base[0],at:-1}]),'application/octet-stream')).status,422);
 const moved=base.map(s=>({...s,at:rate*2})),m=await timing(wave,plan,moved);assert.equal(m.misses,0);
 const mp=readPcmWav(m.wav),wp=readPcmWav(wave);for(let i=80;i<rate-80;i++){assert.equal(mp.sample(rate*2+i),wp.sample(rate*.5+i));assert.equal(mp.sample(rate*.5+i),0);}
 sameOutside(wave,m.wav,[[rate*.5,rate*1.5],[rate*2,rate*3]]);
 const resized=[{...base[0],length:Math.round(rate*1.2)}],stretch=await timing(wave,plan,resized),observed=await analyze(stretch.wav);
 assert.equal(stretch.misses,1);assert.equal(stretch.hits,0);assert.ok(Math.abs(pitch(observed,.75,1.45)-5700)<25);
 const repeat=await timing(wave,plan,resized);assert.equal(repeat.hits,1);assert.equal(repeat.misses,0);assert.deepEqual(repeat.wav,stretch.wav);sameOutside(wave,stretch.wav,[[rate*.5,rate*1.7]]);
 console.log('PASS_JWOO54_TIMING_ORACLE moveExact=true vacatedSilence=true fixedDuration=true pitchPreserved=true cacheRepeat=true auth=true');
 for(const model of models){
  const tone=model.gender==='남성'?48:60,score=validatePlan({duration:5760,tempos:[{position:0,bpm:120},{position:2880,bpm:90}],notes:[{position:480,duration:960,tone,lyric:'나'},{position:1920,duration:720,tone:tone+2,lyric:'빛'},{position:3120,duration:960,tone:tone+4,lyric:'이'},{position:4560,duration:960,tone:tone+2,lyric:'다'}]});
  const r=await req('/render',{method:'POST',body:{plan:score,modelId:model.id,style:STYLES.neutral}});assert.equal(r.status,200);const original=Buffer.from(await r.arrayBuffer()),originalSha=sha(original),originalPcm=readPcmWav(original),sr=originalPcm.rate,notes=initialSegments(score,sr,originalPcm.frames);
  const split=splitSegment(notes,0,Math.round((notes[0].start+notes[0].end)/2),sr),splitResult=await timing(original,score,split);assert.deepEqual(splitResult.wav,original);assert.deepEqual(mergeSegments(split,0),notes);
  // Stage 3 pitch + gain computed once from immutable source. Stage 4 always
  // derives timing from that exact pitch revision, never from a previous timing output.
  const tr=await post('/tune',encodeTuneRequest(original,originalSha,score,[{index:0,edit:{center:100,gain:-6}},{index:1,edit:{gain:-6}}]),'application/octet-stream');assert.equal(tr.status,200);const tuned=Buffer.from(await tr.arrayBuffer()),tunedSha=sha(tuned),inputObs=await analyze(tuned);
  const newNotes=notes.map((s,i)=>i===0?{...s,at:Math.round(.25*sr),length:Math.round(1.2*sr)}:s);
  const a=await timing(tuned,score,newNotes);assert.equal(a.misses,1);assert.equal(a.hits,0);
  const outObs=await analyze(a.wav),shiftError=Math.abs(pitch(outObs,.5,1.2)-pitch(inputObs,.75,1.25));assert.ok(shiftError<25,JSON.stringify({model:model.id,shiftError}));
  const x=readPcmWav(tuned),y=readPcmWav(a.wav),seg=newNotes[0],guard=timingGuard(seg,sr),edge=Math.ceil(.005*sr);
  for(let i=edge;i<guard;i++){assert.equal(y.sample(seg.at+i),x.sample(seg.start+i));assert.equal(y.sample(seg.at+seg.length-1-i),x.sample(seg.end-1-i));}
  sameOutside(tuned,a.wav,[[seg.start,seg.end],[seg.at,seg.at+seg.length]]);
  const again=await timing(tuned,score,newNotes);assert.equal(again.hits,1);assert.equal(again.misses,0);assert.deepEqual(again.wav,a.wav);
  const revised=newNotes.map((s,i)=>i===1?{...s,length:Math.round((s.end-s.start)*.9)}:s);
  const b=await timing(tuned,score,revised);assert.equal(b.hits,1);assert.equal(b.misses,1);const bPcm=readPcmWav(b.wav);
  for(let i=seg.at;i<seg.at+seg.length;i++)assert.equal(bPcm.sample(i),y.sample(i));
  const reset=await timing(tuned,score,notes);assert.deepEqual(reset.wav,tuned);
  assert.equal(sha(original),originalSha);assert.equal(sha(tuned),tunedSha);
  assert.ok(a.ms<2000&&again.ms<500,JSON.stringify({cold:a.ms,warm:again.ms}));
  console.log('JWOO54_REAL_TIMING '+JSON.stringify({platform:process.platform,arch:process.arch,model:model.catalogId,sourceUnchanged:true,pitchRevisionUnchanged:true,sourceSha:originalSha,pitchSha:tunedSha,outputSha:sha(a.wav),pitchErrorCents:shiftError,coldMs:a.ms,warmMs:again.ms,cacheReuseOnOtherEdit:true,guardsExact:true,untouchedExact:true,splitMergeExact:true,resetExact:true,frames:originalPcm.frames,aiResynthesisDuringTiming:0,audition:'NOT_RUN'}));
 }
 console.log('PASS_JWOO54_REAL_TIMING dualNative=true move=true resize=true splitMerge=true hybrid=true regionCache=true sourceExact=true');
}
