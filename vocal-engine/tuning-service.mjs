// Same origin / authorization and exclusive engine job as analysis.
import {createHash} from 'node:crypto';
import {mkdtemp,open,readFile,stat,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readPcmWav,encodePcm16} from '../src/vocal-workflow.js';
import {validatePlan} from '../src/vocal-core.js';
import {TUNING_VERSION,buildControls,normalizeEdits,hasTuningSignal} from '../src/vocal-tuning.js';
const run=promisify(execFile),hash=b=>createHash('sha256').update(b).digest('hex'),maxMeta=2*1024*1024,maxWav=120*1024*1024;
export async function readTuneBody(req){
 let n=0;const chunks=[];const declared=req.headers['content-length'];if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxMeta+maxWav+4))throw Error('Tuning request too large');
 for await(const c of req){n+=c.length;if(n>maxMeta+maxWav+4)throw Error('Tuning request too large');chunks.push(c);}
 const data=Buffer.concat(chunks,n);if(n<4)throw Error('Tuning request too short');const len=data.readUInt32LE(0);if(!len||len>maxMeta||n-4-len<44||n-4-len>maxWav)throw Error('Tuning request bounds');
 return {meta:JSON.parse(data.subarray(4,4+len).toString('utf8')),bytes:data.subarray(4+len)};
}
export async function tuneWav(executable,analysisService,{meta,bytes}){
 if(!meta||Object.keys(meta).sort().join(',')!=='edits,plan,sourceSha256,version'||meta.version!==TUNING_VERSION||meta.sourceSha256!==hash(bytes))throw Error('Tuning source mismatch');
 const plan=validatePlan(meta.plan),edits=normalizeEdits(meta.edits,plan.notes.length),a=readPcmWav(bytes);
 if(a.format!==1||a.bits!==16||a.channels!==1||a.rate<16000||a.rate>96000||a.rate%100)throw Error('PCM16 mono required');
 if(!edits.some(x=>hasTuningSignal(x.edit)))return bytes; // exact RIFF byte bypass, including metadata
 const observed=JSON.parse((await analysisService.analyze(bytes)).body);
 const {controls,windows}=buildControls(observed,plan,edits);
 if(windows.some(w=>w.end>a.seconds+.011))throw Error('Note beyond source');
 const dir=await mkdtemp(path.join(tmpdir(),'jwoo-tune-'));
 try{
  const input=path.join(dir,'source.f32'),control=path.join(dir,'control.f32'),output=path.join(dir,'tuned.f32');
  const file=await open(input,'wx',0o600);try{for(let i=0;i<a.frames;){const n=Math.min(32768,a.frames-i),b=Buffer.allocUnsafe(n*4);for(let j=0;j<n;j++)b.writeFloatLE(a.sample(i+j),j*4);await file.writeFile(b);i+=n;}}finally{await file.close();}
  const c=Buffer.allocUnsafe(controls.length*4);for(let i=0;i<controls.length;i++)c.writeFloatLE(controls[i],i*4);await writeFile(control,c,{flag:'wx',mode:0o600});
  await run(executable,['--tune',input,control,output,String(a.rate),String(a.frames)],{timeout:115000,maxBuffer:1024*1024,windowsHide:true});
  if((await stat(output)).size!==a.frames*4)throw Error('Unexpected tuned length');
  const raw=await readFile(output);
  return encodePcm16({rate:a.rate,channels:1,frames:a.frames,sample:i=>{const x=raw.readFloatLE(i*4);if(!Number.isFinite(x)||x>32767/32768+.0000001||x< -1.0000001)throw Error('Invalid tuned sample');return x;}});
 }finally{await rm(dir,{recursive:true,force:true});}
}
