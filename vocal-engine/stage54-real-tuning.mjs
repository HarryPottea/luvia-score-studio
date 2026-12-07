// Numerical DSP acceptance on actual licensed native voices plus independent synthetic oracles.
// Never publish audio or model files; no perceptual quality or latency claims.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validatePlan,STYLES} from '../src/vocal-core.js';
import {validateAnalysis,mapAnalysisToScore,midiFromHz} from '../src/vocal-analysis.js';
import {readPcmWav,encodePcm16} from '../src/vocal-workflow.js';
import {encodeTuneRequest,buildControls} from '../src/vocal-tuning.js';
const digest=b=>createHash('sha256').update(b).digest('hex');
const median=v=>{assert.ok(v.length>0,'missing voiced frames');return [...v].sort((a,b)=>a-b)[Math.floor(v.length/2)];};
function unchangedOutside(a,b,windows){const x=readPcmWav(a),y=readPcmWav(b);assert.equal(y.frames,x.frames);assert.equal(y.rate,x.rate);assert.equal(y.channels,x.channels);let checked=0;for(let i=0;i<x.frames;i++){const t=i/x.rate;if(windows.some(([l,r])=>t>=l-.02&&t<=r+.02))continue;assert.equal(y.sample(i),x.sample(i),'unexpected sample modification');checked++;}assert.ok(checked>0);}
function stats(a,lo,hi){const p=[];for(let i=Math.ceil(lo*100);i<Math.floor(hi*100);i++)if(a.frames[i]?.[0])p.push([i,100*midiFromHz(a.frames[i][0])]);assert.ok(p.length>10);const mt=p.reduce((s,x)=>s+x[0],0)/p.length,mc=p.reduce((s,x)=>s+x[1],0)/p.length,den=p.reduce((s,x)=>s+(x[0]-mt)**2,0),slope=p.reduce((s,x)=>s+(x[0]-mt)*(x[1]-mc),0)/den,rms=Math.sqrt(p.reduce((s,x)=>s+(x[1]-mc-slope*(x[0]-mt))**2,0)/p.length);return {slope,rms,median:median(p.map(x=>x[1]))};}
function bandCenter(bytes,hz,lo,hi){const p=readPcmWav(bytes),first=Math.round(lo*p.rate),n=Math.round((hi-lo)*p.rate);let sum=0,weighted=0;for(let k=1;k<=16;k++){let a=0,b=0;for(let j=0;j<n;j++){const w=.5-.5*Math.cos(2*Math.PI*j/(n-1)),v=p.sample(first+j)*w,phase=2*Math.PI*k*hz*j/p.rate;a+=v*Math.cos(phase);b+=v*Math.sin(phase);}const power=a*a+b*b;sum+=power;weighted+=power*k*hz;}assert.ok(sum>0);return weighted/sum;}
export async function verifyActualTuning({req,host,key,origin,models}){
 assert.equal(process.env.CI,'true');assert.equal(models.length,2);assert.equal((await (await req('/health')).json()).audioTuning,true);
 const post=(route,body,type,token=key,from=origin)=>fetch(host+route,{method:'POST',headers:{Origin:from,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':type},body,signal:AbortSignal.timeout(135000)});
 async function analyze(bytes){const r=await post('/analyze',bytes,'audio/wav');assert.equal(r.status,200);const a=validateAnalysis(await r.json());assert.equal(a.sourceSha256,digest(bytes));return a;}
 async function tune(bytes,plan,edits){const original=digest(bytes),before=performance.now(),r=await post('/tune',encodeTuneRequest(bytes,original,plan,edits),'application/octet-stream');if(!r.ok)throw Error('tune '+r.status+' '+await r.text());const out=Buffer.from(await r.arrayBuffer()),a=readPcmWav(bytes),b=readPcmWav(out);assert.equal(b.frames,a.frames);assert.equal(b.rate,a.rate);assert.equal(b.bits,16);assert.equal(b.channels,1);assert.equal(digest(bytes),original);return {out,ms:performance.now()-before};}
 const rate=16000,plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:2880,tone:57,lyric:'아'}]});
 let phase=0;const variable=encodePcm16({rate,channels:1,frames:rate*4,sample:i=>{const t=i/rate,ct=40*(t-2)+35*Math.sin(2*Math.PI*4*t);phase+=2*Math.PI*220*Math.pow(2,ct/1200)/rate;return t>=.5&&t<3.5?.12*Math.sin(phase)+.06*Math.sin(2*phase):0;}});
 const ob=await analyze(variable),baseline=stats(ob,.8,3.2);
 const binary=encodeTuneRequest(variable,digest(variable),plan,[{index:0,edit:{center:50}}]);
 assert.equal((await post('/tune',binary,'application/octet-stream',null)).status,401);
 assert.equal((await post('/tune',binary,'application/octet-stream',key,'https://untrusted.invalid')).status,403);
 assert.equal((await post('/tune',binary,'audio/wav')).status,415);
 assert.equal((await post('/tune',encodeTuneRequest(variable,'a'.repeat(64),plan,[]),'application/octet-stream')).status,422);
 assert.equal((await post('/tune',new Uint8Array(5),'application/octet-stream')).status,422);
 const neutral=await tune(variable,plan,[]);assert.deepEqual(neutral.out,Buffer.from(variable));
 const mod=await tune(variable,plan,[{index:0,edit:{modulation:0,gain:-6}}]),drift=await tune(variable,plan,[{index:0,edit:{drift:0,gain:-6}}]);
 const sm=stats(await analyze(mod.out),.8,3.2),sd=stats(await analyze(drift.out),.8,3.2);
 assert.ok(baseline.rms>15&&Math.abs(baseline.slope)>.2,JSON.stringify(baseline));assert.ok(sm.rms<baseline.rms*.45,JSON.stringify({baseline,sm}));assert.ok(Math.abs(sd.slope)<Math.abs(baseline.slope)*.45,JSON.stringify({baseline,sd}));
 unchangedOutside(variable,mod.out,[[.5,3.5]]);unchangedOutside(variable,drift.out,[[.5,3.5]]);
 const harmonic=encodePcm16({rate,channels:1,frames:rate*4,sample:i=>{const t=i/rate;if(t<.5||t>=3.5)return 0;let x=0;for(let k=1;k<=16;k++)x+=.035*Math.exp(-.5*((k*220-880)/310)**2)*Math.sin(2*Math.PI*k*220*t);return x;}});
 const form=await tune(harmonic,plan,[{index:0,edit:{formant:3,gain:-6}}]),hc=bandCenter(harmonic,220,1.1,1.6),fc=bandCenter(form.out,220,1.1,1.6),formF0=stats(await analyze(form.out),1.1,2.9).median;
 assert.ok(fc>hc*1.07,JSON.stringify({hc,fc}));assert.ok(Math.abs(formF0-5700)<20,JSON.stringify({formF0}));unchangedOutside(harmonic,form.out,[[.5,3.5]]);
 console.log('PASS_JWOO54_TUNING_ORACLES '+JSON.stringify({baseline,modulation:sm,drift:sd,formantBeforeHz:hc,formantAfterHz:fc,formantPitchCents:formF0,neutralExact:true,authorization:true}));
 for(const model of models){
  const base=model.gender==='남성'?48:60;
  const score=validatePlan({duration:5760,tempos:[{position:0,bpm:120},{position:2880,bpm:90}],notes:[{position:480,duration:960,tone:base,lyric:'나'},{position:1920,duration:720,tone:base+2,lyric:'빛'},{position:3120,duration:960,tone:base+4,lyric:'이'},{position:4560,duration:960,tone:base+2,lyric:'다'}]});
  const original=await req('/render',{method:'POST',body:{plan:score,modelId:model.id,style:STYLES.neutral}});assert.equal(original.status,200);
  const bytes=Buffer.from(await original.arrayBuffer()),sha=digest(bytes),before=await analyze(bytes),map=mapAnalysisToScore(before,score);
  const bypass=await tune(bytes,score,[]);assert.deepEqual(bypass.out,bytes);
  const fixed=await tune(bytes,score,[{index:0,edit:{center:100,gain:-6}}]),fixedObs=await analyze(fixed.out);
  const shift=stats(fixedObs,.75,1.25).median-stats(before,.75,1.25).median;
  assert.ok(Math.abs(shift-100)<=15,JSON.stringify({model:model.id,shift}));unchangedOutside(bytes,fixed.out,[[.5,1.5]]);
  const edits=[{index:0,edit:{center:100,gain:-6}},{index:1,edit:{curve:[[0,0],[.5,60],[1,0]],modulation:0,drift:0,gain:-6}},{index:2,edit:{formant:2,gain:-6}},{index:3,edit:{gain:-6}}];
  const combined=await tune(bytes,score,edits),after=await analyze(combined.out),expected=buildControls(before,score,edits).controls;
  const pitchErrors=[];for(let i=215;i<260;i++){if(before.frames[i]?.[0]&&after.frames[i]?.[0])pitchErrors.push(Math.abs(1200*Math.log2(after.frames[i][0]/before.frames[i][0])-expected[i*5]));}
  assert.ok(pitchErrors.length>=15&&median(pitchErrors)<=22,JSON.stringify({model:model.id,error:pitchErrors.length?median(pitchErrors):null,count:pitchErrors.length}));
  const formStart=map.notes[2].scoreStart,formEnd=map.notes[2].scoreEnd;
  const originalPcm=readPcmWav(bytes),combinedPcm=readPcmWav(combined.out);let formDiff=0,ampError=0,ampCount=0;
  for(let i=Math.ceil((formStart+.15)*originalPcm.rate);i<Math.floor((formEnd-.15)*originalPcm.rate);i+=23)formDiff+=Math.abs(combinedPcm.sample(i)-originalPcm.sample(i));
  assert.ok(formDiff>.1);for(let i=Math.ceil((map.notes[3].scoreStart+.15)*originalPcm.rate);i<Math.floor((map.notes[3].scoreEnd-.15)*originalPcm.rate);i+=19){ampError=Math.max(ampError,Math.abs(combinedPcm.sample(i)-originalPcm.sample(i)*Math.pow(10,-6/20)));ampCount++;}
  assert.ok(ampCount>100&&ampError<=1/32768+.000001,JSON.stringify({ampCount,ampError}));
  unchangedOutside(bytes,combined.out,map.notes.map(n=>[n.scoreStart,n.scoreEnd]));
  const repeat=await tune(bytes,score,edits);assert.deepEqual(repeat.out,combined.out,'deterministic same-source repeat');
  assert.equal(digest(bytes),sha);assert.notEqual(digest(combined.out),sha);
  console.log('JWOO54_REAL_TUNING '+JSON.stringify({platform:process.platform,arch:process.arch,model:model.catalogId,sourceSha256:sha,outputSha256:digest(combined.out),centerShiftCents:shift,curveMedianErrorCents:median(pitchErrors),formantSampleDifference:formDiff,gainMaxAbsError:ampError,neutralExact:true,untouchedExact:true,repeatExact:true,sourceUnchanged:true,combinedMs:combined.ms,fixedMs:fixed.ms,aiResynthesisDuringTuning:0,audition:'NOT_RUN'}));
 }
 console.log('PASS_JWOO54_REAL_TUNING dualNative=true center=true modulation=true drift=true curve=true formant=true gain=true originalExact=true historySourceRepeat=true');
}
