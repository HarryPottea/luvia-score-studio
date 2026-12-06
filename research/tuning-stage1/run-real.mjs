import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {validatePlan,STYLES,secondsAt} from '../../src/vocal-core.js';
import {validateRenderedWav} from '../../vocal-engine/wav-gate.mjs';
const run=promisify(execFile);
export async function runTuningLab({root,req,models}){
 assert.equal(process.env.CI,'true');
 assert.equal(process.env.JWOO_STAGE54_TUNING_LAB,'1');
 const python=process.env.JWOO_TUNING_PYTHON,exe=process.env.JWOO_TUNING_STRETCH,output=process.env.JWOO_TUNING_REPORT;
 assert.ok(python&&exe&&output);
 await mkdir(output,{recursive:true});
 const work=path.join(root,'tuning54');await mkdir(work);
 assert.equal(models.length,2);
 for(const model of models){
  const base=model.gender==='남성'?48:60;
  const notes=[{position:480,duration:1440,tone:base,lyric:'빛'},
   {position:2400,duration:1440,tone:base+2,lyric:'이'},
   {position:4320,duration:1440,tone:base+4,lyric:'나'},
   {position:6240,duration:1440,tone:base+2,lyric:'는'},
   {position:8160,duration:960,tone:base,lyric:'꿈'}];
  const plan=validatePlan({duration:9600,tempos:[{position:0,bpm:120}],notes});
  const response=await req('/render',{method:'POST',body:{plan,modelId:model.id,style:STYLES.neutral}});
  assert.equal(response.status,200);
  const wav=validateRenderedWav(Buffer.from(await response.arrayBuffer()),secondsAt(plan,9120),secondsAt(plan,9600));
  const source=path.join(work,model.catalogId+'.wav');
  await writeFile(source,wav,{flag:'wx',mode:0o600});
  const metadata=notes.map(n=>[secondsAt(plan,n.position),secondsAt(plan,n.position+n.duration),n.tone]);
  const report=path.join(output,model.catalogId+'.json');
  const script=fileURLToPath(new URL('./benchmark.py',import.meta.url));
  const result=await run(python,[script,'--wav',source,'--notes',JSON.stringify(metadata),'--model',model.catalogId,'--exe',exe,'--out',report],{timeout:600000,maxBuffer:4*1024*1024});
  console.log(result.stdout);
  assert.deepEqual(await readFile(source),Buffer.from(wav));
  const pack=path.join(work,model.catalogId+'-listen');
  const packResult=await run(python,[fileURLToPath(new URL('./listen_pack.py',import.meta.url)),'--wav',source,'--exe',exe,'--out',pack],{timeout:240000,maxBuffer:1024*1024});
  const manifest=JSON.parse(await readFile(path.join(pack,'manifest.json'),'utf8'));
  assert.equal(manifest.sourceUnchanged,true);assert.equal(manifest.aiResynthesisCalls,0);
  assert.equal(manifest.files.length,9);
  assert.equal(new Set(manifest.files.map(f=>f.file)).size,9);
  const {createHash}=await import('node:crypto');
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  assert.equal(manifest.sourceSha256,digest(Buffer.from(wav)));
  for(const item of manifest.files){
   assert.match(item.file,/^(pitch|mod|time)-(ref|a|b)\.wav$/);
   assert.equal(item.sha256,digest(await readFile(path.join(pack,item.file))));
  }
  assert.equal((await readFile(path.join(pack,'listen.html'),'utf8')).match(/<audio controls/g)?.length,9);
  assert.deepEqual(await readFile(source),Buffer.from(wav));
  console.log(packResult.stdout);
  // Local pack lives under disposable test root, never uploaded.

  // A distinct 60-second score, not concatenated copies of the 10s fixture.
  const phrase=['바','람','이','부','는','길','을','따','라','빛','을','향','해','걷','는','다'];
  const pattern=[0,2,4,7,5,4,2,0,4,5,7,9,7,4,2,0];
  const longNotes=Array.from({length:56},(_,i)=>({
   position:480+i*960,duration:[480,720,840,960][i%4],
   tone:base+pattern[(i+Math.floor(i/16)*3)%pattern.length],lyric:phrase[i%phrase.length]
  }));
  const longPlan=validatePlan({duration:57600,tempos:[{position:0,bpm:120}],notes:longNotes});
  const longer=await req('/render',{method:'POST',body:{plan:longPlan,modelId:model.id,style:STYLES.neutral}});
  assert.equal(longer.status,200);
  const longWav=validateRenderedWav(Buffer.from(await longer.arrayBuffer()),secondsAt(longPlan,longNotes.at(-1).position+longNotes.at(-1).duration),60);
  const longSource=path.join(work,model.catalogId+'-long.wav');
  await writeFile(longSource,longWav,{flag:'wx',mode:0o600});
  const longReport=path.join(output,model.catalogId+'-long.json');
  const longResult=await run(python,[fileURLToPath(new URL('./long_benchmark.py',import.meta.url)),'--wav',longSource,'--model',model.catalogId,'--exe',exe,'--out',longReport],{timeout:600000,maxBuffer:1024*1024});
  console.log(longResult.stdout);
  assert.deepEqual(await readFile(longSource),Buffer.from(longWav));
 }
 console.log('JWOO54_ACTUAL_DUAL_VOCAL_LAB source=managed-native-render modelCount=2 noAudioPublished=true');
}
