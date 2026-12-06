import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validatePlan,STYLES,secondsAt} from '../src/vocal-core.js';
import {validateAnalysis,mapAnalysisToScore} from '../src/vocal-analysis.js';
import {readPcmWav,encodePcm16} from '../src/vocal-workflow.js';
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function verifyActualAnalysis({req,host,key,origin,models}){
 assert.equal(process.env.CI,'true');assert.equal(models.length,2);
 const call=(bytes,token=key,from=origin,type='audio/wav')=>fetch(host+'/analyze',{method:'POST',headers:{Origin:from,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':type},body:bytes,signal:AbortSignal.timeout(135000)});
 assert.equal((await (await req('/health')).json()).audioAnalysis,true);
 const fixture=encodePcm16({rate:44100,channels:1,frames:44100,sample:i=>i<22050?.2*Math.sin(2*Math.PI*220*i/44100):0});
 assert.equal((await call(fixture,null)).status,401);assert.equal((await call(fixture,key,'https://untrusted.invalid')).status,403);assert.equal((await call(fixture,key,origin,'text/plain')).status,415);assert.equal((await call(new Uint8Array(44))).status,422);
 const sil=encodePcm16({rate:44100,channels:1,frames:4410,sample:()=>0});
 const sr=await call(sil);assert.equal(sr.status,200);const sa=validateAnalysis(await sr.json());assert.ok(sa.frames.every(r=>r.every(v=>v===0)));
 const first=await call(fixture);assert.equal(first.status,200);assert.equal(first.headers.get('X-JWOO-Analysis-Cache'),'miss');const synthetic=validateAnalysis(await first.json());const hz=synthetic.frames.slice(10,40).filter(x=>x[0]>0).map(x=>x[0]);assert.ok(hz.length>=25&&hz.every(v=>Math.abs(v-220)<3));assert.ok(synthetic.frames.slice(60).every(x=>x[0]===0));
 const changed=encodePcm16({rate:44100,channels:1,frames:44100,sample:i=>i<22050?.2*Math.sin(2*Math.PI*330*i/44100):0});const cr=await call(changed);assert.equal(cr.headers.get('X-JWOO-Analysis-Cache'),'miss');assert.notEqual((await cr.json()).sourceSha256,synthetic.sourceSha256);
 for(const model of models){
  const b=model.gender==='남성'?48:60;
  // Distinct tempos, leading rest, internal rests and multiple lyric vowels.
  const plan=validatePlan({duration:5760,tempos:[{position:0,bpm:120},{position:2880,bpm:90}],notes:[{position:480,duration:960,tone:b,lyric:'나'},{position:1920,duration:720,tone:b+2,lyric:'빛'},{position:3120,duration:960,tone:b+4,lyric:'이'},{position:4560,duration:960,tone:b+2,lyric:'다'}]});
  const render=await req('/render',{method:'POST',body:{plan,modelId:model.id,style:STYLES.neutral}});assert.equal(render.status,200);
  const bytes=Buffer.from(await render.arrayBuffer()),sha=digest(bytes),pcm=readPcmWav(bytes);
  const before=performance.now(),r=await call(bytes);assert.equal(r.status,200);assert.equal(r.headers.get('X-JWOO-Analysis-Cache'),'miss');const result=validateAnalysis(await r.json()),ms=performance.now()-before;
  assert.equal(result.sourceSha256,sha);assert.equal(result.samples,pcm.frames);assert.equal(result.rate,pcm.rate);
  const mapped=mapAnalysisToScore(result,plan);assert.equal(mapped.notes.length,4);
  for(const [i,n] of mapped.notes.entries()){assert.ok(n.centerCents!==null&&n.voicedCoverage>.4,JSON.stringify(n));assert.ok(Math.abs(n.deviationCents)<=65,JSON.stringify(n));assert.ok(Math.abs(n.scoreStart-secondsAt(plan,plan.notes[i].position))<1e-8);assert.ok(n.voicedStart>=n.scoreStart-.011&&n.voicedEnd<=n.scoreEnd+.011);}
  const hit=await call(bytes);assert.equal(hit.status,200);assert.equal(hit.headers.get('X-JWOO-Analysis-Cache'),'hit');assert.deepEqual(await hit.json(),result);
  for(let i=0;i<result.frames.length;i+=17){const hop=pcm.rate/100,lo=i*hop,hi=Math.min(lo+hop,pcm.frames);let min=1,max=-1,power=0;for(let j=lo;j<hi;j++){const v=pcm.sample(j);min=Math.min(min,v);max=Math.max(max,v);power+=v*v;}const row=result.frames[i];assert.ok(Math.abs(row[1]-min)<.00002&&Math.abs(row[2]-max)<.00002&&Math.abs(row[3]-Math.sqrt(power/(hi-lo)))<.00002);}
  assert.equal(digest(bytes),sha);
  console.log('JWOO54_REAL_ANALYSIS '+JSON.stringify({platform:process.platform,arch:process.arch,model:model.catalogId,sha,frames:result.frames.length,samples:result.samples,ms,notes:mapped.notes.map(n=>({index:n.index,tone:n.tone,center:n.centerCents,deviation:n.deviationCents,coverage:n.voicedCoverage,voicedStart:n.voicedStart,voicedEnd:n.voicedEnd})),cache:'miss+hit',waveformChecked:true,sourceUnchanged:true,analysisAiResynthesis:0}));
 }
 // Longer audio with changing pitch near every 10s block seam; synthetic oracle,
 // not representative singing or evidence of full spectral analysis.
 const rate=16000,duration=31,wave=encodePcm16({rate,channels:1,frames:rate*duration,sample:i=>.15*Math.sin(2*Math.PI*220*i/rate)});
 const rr=await call(wave);assert.equal(rr.status,200);const aa=validateAnalysis(await rr.json());assert.equal(aa.frames.length,3100);
 for(const index of [999,1000,1001,1999,2000,2001,2999,3000])assert.ok(Math.abs(aa.frames[index][0]-220)<5,JSON.stringify(aa.frames[index]));
 console.log('PASS_JWOO54_ANALYSIS_BOUNDARIES 31s=true 10sSeams=true auth=true malformed=true silence=true cacheContentKey=true');
}
