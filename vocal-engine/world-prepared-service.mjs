// Experimental backing service; not exposed by the server unless explicitly
// wired to dedicated Desktop authorization. One bounded source cache only.
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {readPcmWav} from '../src/vocal-workflow.js';
import {monitorFrameCount,prepareMonitorPcm} from '../src/vocal-monitor-source.js';
const run=promisify(execFile),rate=48000,hop=480,fft=4096,bins=2049;
export const WORLD_PREPARED_WAV_LIMIT=2*30*96000+8192;
const binarySize=(samples,frames,version)=>32+4*(samples+(samples&1))+8*frames+(version===1?16:8)*frames*bins;
function fail(message,status=422){return Object.assign(Error(message),{status});}
function validatePack(data,n){
 const frames=Math.floor(n/hop)+11,version=data.length>=32?data.readUInt32LE(4):0;
 if(![1,2].includes(version)||(version===1&&n>12*rate)||data.length!==binarySize(n,frames,version)||data.readUInt32LE(0)!==0x3154574a||
    data.readUInt32LE(8)!==rate||data.readUInt32LE(12)!==n||data.readUInt32LE(16)!==frames||
    data.readUInt32LE(20)!==fft||data.readUInt32LE(24)||data.readUInt32LE(28))
  throw fail('PREPARED_WORLD_OUTPUT_INVALID');
 return data;
}
export function createWorldPreparedService(executable){
 if(!path.isAbsolute(executable))throw Error('Absolute WORLD packer path required');
 let cached=null,active=null,epoch=0,closed=false;
 function clear(){epoch++;cached=null;active?.abort();}
 return {
  clear,
  close(){closed=true;clear();},
  busy(){return active!==null;},
  async prepare(bytes,claimedSha,{signal}={}){
   if(closed||signal?.aborted)throw fail('PREPARED_WORLD_UNAVAILABLE',503);
   if(!Buffer.isBuffer(bytes)||bytes.length>WORLD_PREPARED_WAV_LIMIT||!/^([a-f0-9]{64})$/.test(claimedSha||''))
    throw fail('PREPARED_WORLD_INPUT_INVALID',400);
   const sha=createHash('sha256').update(bytes).digest('hex');
   if(sha!==claimedSha)throw fail('PREPARED_WORLD_SOURCE_MISMATCH',400);
   if(cached?.sha===sha)return {sha,packed:Buffer.from(cached.packed),hit:true};
   if(active)throw fail('PREPARED_WORLD_BUSY',409);
   let wav;
   try{wav=readPcmWav(bytes);}catch{throw fail('PREPARED_WORLD_INPUT_INVALID',400);}
   let monitorFrames;
   try{monitorFrames=monitorFrameCount(wav);}catch{throw fail('PREPARED_WORLD_UNSUPPORTED_WAV',400);}
   const controller=new AbortController(),ticket=epoch;active=controller;
   const combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
   let dir;
   try{
    const pcm=prepareMonitorPcm(wav),marks=Buffer.allocUnsafe(monitorFrames*4);
    for(let i=0;i<monitorFrames;i++)marks.writeFloatLE(pcm[i],i*4);
    dir=await mkdtemp(path.join(tmpdir(),'jwoo-prepared-'));
    const input=path.join(dir,'source.f32'),output=path.join(dir,'prepared.bin');
    await writeFile(input,marks,{flag:'wx',mode:0o600,signal:combined});
    try{await run(executable,[input,output],{signal:combined,timeout:45000,maxBuffer:65536,windowsHide:true});}
    catch{throw fail(combined.aborted?'PREPARED_WORLD_CANCELLED':'PREPARED_WORLD_ANALYSIS_FAILED');}
    const expected=(monitorFrames<=12*rate?[1,2]:[2]).map(v=>binarySize(monitorFrames,Math.floor(monitorFrames/hop)+11,v));
    if(!expected.includes((await stat(output)).size))throw fail('PREPARED_WORLD_OUTPUT_INVALID');
    const packed=validatePack(await readFile(output,{signal:combined}),monitorFrames);
    if(ticket!==epoch||closed||combined.aborted)throw fail('PREPARED_WORLD_CANCELLED');
    cached={sha,packed};return {sha,packed:Buffer.from(packed),hit:false};
   }finally{
    try{if(dir)await rm(dir,{recursive:true,force:true,maxRetries:3});}
    finally{if(active===controller)active=null;}
   }
  }
 };
}
