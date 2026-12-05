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
 }
 console.log('JWOO54_ACTUAL_DUAL_VOCAL_LAB source=managed-native-render modelCount=2 noAudioPublished=true');
}
