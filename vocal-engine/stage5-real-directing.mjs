import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {applyNoteEdits,buildUstx,validatePlan,STYLES,secondsAt} from '../src/vocal-core.js';
import {readPcmWav,alignedVocal,timelineFor} from '../src/vocal-workflow.js';
import {regionPlan} from '../src/vocal-iteration.js';
import {registerShift,applyVocalRegister} from '../src/vocal-register.js';
import {drawPitchStroke} from '../src/vocal-pitch-roll.js';
import {validateRenderedWav} from './wav-gate.mjs';
import {verifyActualExpression} from './real-expression-smoke.mjs';
const run=promisify(execFile);
const hash=b=>createHash('sha256').update(b).digest('hex');
function rms(bytes,start,end){const a=readPcmWav(bytes),lo=Math.round(start*a.rate),hi=Math.min(a.frames,Math.round(end*a.rate));let s=0;assert.ok(hi>lo);for(let i=lo;i<hi;i++)s+=a.sample(i)**2;return Math.sqrt(s/(hi-lo));}
export async function verifyManagedDirecting({renderer,data,root,model,host,key,origin}){
 assert.equal(process.env.CI,'true');
 assert.ok(model.expressions.includes('dyn')&&model.expressions.includes('phoneme-timing'));
 const work=path.join(root,'directing-'+model.catalogId);await mkdir(work);
 const opts={env:{...process.env,JWOO_ENGINE_DATA:data,JWOO_ENGINE_CACHE:path.join(work,'cache')},maxBuffer:1024*1024,timeout:550000};
 const headers={Authorization:'Bearer '+key,Origin:origin};
 // Existing real pitch/vibrato/variance and pronunciation gate on the actual
 // managed model version, not the old v1.5 proof model.
 await verifyActualExpression({renderer,work,opts,run,model,host,headers});
 const plan=validatePlan({duration:2880,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:1920,tone:model.gender==='남성'?48:60,lyric:'나'}]});
 const variants={base:{},timing:{onsetTicks:-24},dynamics:{dynamics:-60}};
 const results={};
 for(const [name,edit] of Object.entries(variants)){
  const p=name==='base'?plan:applyNoteEdits(plan,[{index:0,edit}],model);
  const input=path.join(work,name+'.ustx'),output=path.join(work,name+'.wav');
  await writeFile(input,buildUstx(p,model,STYLES.neutral),{flag:'wx',mode:0o600});
  const r=await run(renderer,['render',input,output],{...opts,env:{...opts.env,JWOO_EXPRESSION_TEST:'1',JWOO_ENGINE_CACHE:path.join(work,'cache-'+name)}});
  const line=r.stderr.split(/\r?\n/).find(l=>l.startsWith('EXPRESSION_EVIDENCE '));assert.ok(line,'Native expression evidence missing');
  const evidence=JSON.parse(line.slice('EXPRESSION_EVIDENCE '.length));
  const wav=validateRenderedWav(await readFile(output),secondsAt(p,2400),secondsAt(p,2880));
  results[name]={evidence,sha256:hash(wav),rms:rms(wav,.85,2.1),bytes:wav.length};
 }
 const a=results.base,b=results.timing,d=results.dynamics;
 assert.equal(a.evidence.phones.filter(p=>p.index===0).length,1);
 const ap=a.evidence.phones.find(p=>p.index===0),bp=b.evidence.phones.find(p=>p.index===0);
 assert.equal(ap.phoneme,bp.phoneme);assert.equal(bp.raw,ap.raw);assert.equal(bp.position-ap.position,-24);assert.notEqual(a.sha256,b.sha256);
 assert.ok(Math.abs(d.evidence.dynamicsMin-Math.pow(10,-6/20))<.03,JSON.stringify(d.evidence));
 assert.ok(a.rms>0&&d.rms/a.rms>.28&&d.rms/a.rms<.75,JSON.stringify({base:a.rms,dynamics:d.rms}));
 assert.notEqual(a.sha256,d.sha256);
 const p=applyNoteEdits(plan,[{index:0,edit:{onsetTicks:-24,dynamics:-60}}],model);
 const r=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan:p,modelId:model.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});
 assert.equal(r.status,200,model.catalogId+' combined bridge edit failed');
 const bridge=validateRenderedWav(new Uint8Array(await r.arrayBuffer()),secondsAt(p,2400),secondsAt(p,2880));
 const bad={...p,notes:p.notes.map(n=>({...n,edit:{onsetTicks:-61}}))};
 const rejected=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan:bad,modelId:model.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});
 assert.ok(!rejected.ok);
 if(process.env.JWOO_STAGE6_WORKFLOW==='1'){
  const full={duration:3840,startMeasure:1,measures:[{start:0,end:1920},{start:1920,end:3840}],tempos:[{position:0,bpm:120}],timeline:{startTick:0,endTick:3840,totalTicks:3840,tempos:[{position:0,bpm:120}]},notes:[{position:480,duration:960,tone:model.gender==='남성'?48:60,lyric:'빛'},{position:2400,duration:960,tone:model.gender==='남성'?50:62,lyric:'나',edit:{dynamics:-30}}]};
  const before=JSON.stringify(full),region=regionPlan(full,2,2);assert.equal(JSON.stringify(full),before);assert.equal(region.notes.length,1);assert.equal(region.notes[0].position,480);assert.equal(region.notes[0].edit.dynamics,-30);assert.equal(timelineFor(region).offsetSeconds,2);
  const res=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan:region,modelId:model.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});assert.equal(res.status,200);
  const wav=validateRenderedWav(new Uint8Array(await res.arrayBuffer()),1.5,2),clip=readPcmWav(wav),aligned=alignedVocal(wav,region),pcm=readPcmWav(aligned.wav);assert.equal(aligned.offsetFrames,2*clip.rate);assert.equal(pcm.sample(aligned.offsetFrames-1),0);
  for(let i=0;i<clip.frames;i+=97)assert.ok(Math.abs(pcm.sample(aligned.offsetFrames+i)-clip.sample(i))<=1/32768);
  console.log(JSON.stringify({status:'PASS_STAGE6_REAL_REGION_ALIGNMENT',model:model.catalogId,platform:process.platform,arch:process.arch,notes:region.notes.length,sourceUnchanged:true,offsetFrames:aligned.offsetFrames,rate:clip.rate,clipBytes:wav.length,alignedBytes:aligned.wav.length,audition:'NOT_VERIFIED'}));
 }
 if(process.env.JWOO_STAGE53_FINAL==='1'){
  const source=validatePlan({duration:2880,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:1920,tone:64,lyric:'나'}]});
  const snapshot=JSON.stringify(source),shift=registerShift(source,model,'auto');
  assert.equal(shift,model.gender==='남성'?-12:0);
  const pitch=drawPitchStroke([{at:0,cents:100},{at:25,cents:100},{at:50,cents:100},{at:75,cents:100},{at:100,cents:100}]);
  const expected={tone:65+shift,position:600,duration:1680};
  const changed=applyVocalRegister(applyNoteEdits(source,[{index:0,edit:{geometry:{tone:1,position:120,duration:-240},pitch}}],model),model,String(shift));
  assert.equal(JSON.stringify(source),snapshot);
  assert.deepEqual(({tone:changed.notes[0].tone,position:changed.notes[0].position,duration:changed.notes[0].duration}),expected);
  const ustx=buildUstx(changed,model,STYLES.neutral);
  const note=JSON.parse(ustx.split('\n').find(x=>x.startsWith('voice_parts: ')).slice(13))[0].notes[0];
  assert.equal(note.tone,expected.tone);assert.equal(note.position,expected.position);assert.equal(note.duration,expected.duration);
  assert.equal(note.pitch.data[2].y,10);
  const input=path.join(work,'jwoo53-final.ustx'),output=path.join(work,'jwoo53-final.wav');
  await writeFile(input,ustx,{flag:'wx',mode:0o600});
  const native=await run(renderer,['render',input,output],{...opts,env:{...opts.env,JWOO_EXPRESSION_TEST:'1',JWOO_ENGINE_CACHE:path.join(work,'cache-jwoo53-final')}});
  const evidenceLine=native.stderr.split(/\r?\n/).find(x=>x.startsWith('EXPRESSION_EVIDENCE '));assert.ok(evidenceLine);
  const proof=JSON.parse(evidenceLine.slice('EXPRESSION_EVIDENCE '.length));
  assert.ok(Math.abs(proof.median-(expected.tone*100+100))<=50,JSON.stringify(proof));
  // Korean '나' has a preuttered consonant before its vowel. The note
  // onset is the vowel anchor, not necessarily the first phoneme's raw tick.
  const vowel=proof.phones.filter(p=>p.phoneme==='a'||p.phoneme==='ko/a');
  assert.equal(vowel.length,1,JSON.stringify(proof));
  assert.equal(vowel[0].raw,expected.position,JSON.stringify(proof));
  assert.equal(vowel[0].position,expected.position,JSON.stringify(proof));
  assert.ok(proof.phones.every(p=>p.raw<=expected.position&&p.position===p.raw),JSON.stringify(proof));
  const end=secondsAt(changed,expected.position+expected.duration),total=secondsAt(changed,changed.duration);
  const nativeWav=validateRenderedWav(await readFile(output),end,total);
  const response=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan:changed,modelId:model.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});assert.equal(response.status,200);
  const httpWav=validateRenderedWav(new Uint8Array(await response.arrayBuffer()),end,total);
  console.log(JSON.stringify({status:'PASS_JWOO53_REAL_EDIT_PIPELINE',model:model.catalogId,platform:process.platform,arch:process.arch,registerShift:shift,...expected,pitchMedianCents:proof.median,sourceUnchanged:true,nativeWavBytes:nativeWav.length,httpWavBytes:httpWav.length,actualNative:true,audition:'NOT_VERIFIED'}));
 }
 console.log(JSON.stringify({status:'PASS_STAGE5_REAL_MANAGED_DIRECTING',model:model.catalogId,platform:process.platform,arch:process.arch,caps:model.expressions,phonemeDeltaTicks:bp.position-ap.position,dynamicsDb:-6,rmsRatio:d.rms/a.rms,baseHash:a.sha256,timingHash:b.sha256,dynamicsHash:d.sha256,bridgeBytes:bridge.length,invalidOffsetRejected:true,audition:'NOT_VERIFIED'}));
}
