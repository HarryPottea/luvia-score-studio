// Local authenticated analysis only. Bounded input, temporary PCM, content-addressed LRU.
import {createHash} from 'node:crypto';
import {mkdtemp,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readPcmWav} from '../src/vocal-workflow.js';
import {ANALYSIS_VERSION,validateAnalysis} from '../src/vocal-analysis.js';
const exec=promisify(execFile),limit=24*1024*1024,maxInput=120*1024*1024;
export async function readAnalysisBody(req){
 let n=0;const chunks=[];
 const declared=req.headers['content-length'];if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxInput))throw Error('WAV too large');
 for await(const c of req){n+=c.length;if(n>maxInput)throw Error('WAV too large');chunks.push(c);}
 return Buffer.concat(chunks,n);
}
export function createAnalysisService(executable){
 if(!path.isAbsolute(executable))throw Error('Absolute analyzer path required');
 const cache=new Map();let bytesUsed=0,epoch=0;
 return {clear(){cache.clear();bytesUsed=0;epoch++;},async analyze(bytes){
  const sha=createHash('sha256').update(bytes).digest('hex'),key=ANALYSIS_VERSION+':'+sha;
  if(cache.has(key)){const item=cache.get(key);cache.delete(key);cache.set(key,item);return {body:item,hit:true};}
  const a=readPcmWav(bytes);
  if(a.channels!==1||a.rate<16000||a.rate>96000||a.rate%100)throw Error('Mono vocal at supported sample rate required');
  const ticket=epoch,dir=await mkdtemp(path.join(tmpdir(),'jwoo-analysis-'));
  try{
   const input=path.join(dir,'source.f32'),file=await open(input,'wx',0o600);
   try{for(let i=0;i<a.frames;){const n=Math.min(32768,a.frames-i),b=Buffer.allocUnsafe(n*4);for(let j=0;j<n;j++){const v=a.sample(i+j);if(Math.abs(v)>1.000001)throw Error('Invalid sample range');b.writeFloatLE(v,j*4);}await file.writeFile(b);i+=n;}}finally{await file.close();}
   const {stdout}=await exec(executable,[input,String(a.rate),String(a.frames)],{timeout:115000,maxBuffer:8*1024*1024,windowsHide:true});
   const result=validateAnalysis({version:ANALYSIS_VERSION,sourceSha256:sha,rate:a.rate,samples:a.frames,hopMs:10,frames:JSON.parse(stdout)});
   const body=JSON.stringify(result),size=Buffer.byteLength(body);
   if(ticket===epoch&&size<=limit){while(bytesUsed+size>limit&&cache.size){const k=cache.keys().next().value;bytesUsed-=Buffer.byteLength(cache.get(k));cache.delete(k);}cache.set(key,body);bytesUsed+=size;}
   return {body,hit:false};
  }finally{await rm(dir,{recursive:true,force:true});}
 }};
}
