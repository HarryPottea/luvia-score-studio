// Bounded local PCM preview. This is an experimental, one-source service;
// none of its paths are callable through the ordinary website credential.
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readPcmWav} from '../src/vocal-workflow.js';

const rate=48000, quantum=128, maxSamples=12*rate;
export const LIVE_WAV_LIMIT=maxSamples*2+2048;
const deadline=5000;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const status=(code,message)=>Object.assign(Error(message),{status:code});
const checkEpoch=(id)=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);

function runWorker(executable,file){
 const p=spawn(executable,[file,'--dry-mix'],{stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false,cwd:path.dirname(file)});
 // Errors are consumed by the iterator and request deadline; stderr is never
 // forwarded to the renderer because it can contain local paths.
 p.stderr.resume();p.stdin.on('error',()=>{});p.on('error',()=>{});
 const done=new Promise(resolve=>p.once('close',resolve));
 const stream=p.stdout[Symbol.asyncIterator]();let buffer=Buffer.alloc(0);
 function close(){if(p.exitCode===null&&p.signalCode===null)p.kill();return done;}
 async function grow(){
  let timer;
  try{
   const next=await Promise.race([stream.next(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('preview worker timeout')),deadline))]);
   if(next.done)throw Error('preview worker exited');
   buffer=Buffer.concat([buffer,next.value]);
   if(buffer.length>16384)throw Error('preview worker output exceeds bound');
  }finally{clearTimeout(timer);}
 }
 return {close,write(command){if(p.stdin.destroyed)throw Error('preview worker unavailable');p.stdin.write(command+'\n');},
  async line(){while(buffer.indexOf(10)<0){if(buffer.length>=128)throw Error('invalid preview header');await grow();}
   const n=buffer.indexOf(10);if(n>=128)throw Error('invalid preview header');
   const s=buffer.subarray(0,n).toString('ascii');buffer=buffer.subarray(n+1);return s;},
  async bytes(n){while(buffer.length<n)await grow();const b=buffer.subarray(0,n);buffer=buffer.subarray(n);return b;}};
}

export function createLivePreviewService(executable){
 let current=null,active=false,generation=0,closed=false;
 async function release(s){if(!s)return;try{await s.worker?.close();}finally{await rm(s.dir,{recursive:true,force:true});}}
 const check=()=>{if(closed)throw status(503,'PREVIEW_CLOSED');if(active)throw status(409,'PREVIEW_BUSY');};
 const find=(id)=>{
  if(!checkEpoch(id)||!current||current.id!==id)throw status(404,'PREVIEW_EPOCH');
  return current;
 };
 return {
  async start(bytes,sourceSha){
   check();
   if(!(bytes instanceof Uint8Array)||bytes.length>LIVE_WAV_LIMIT||
    typeof sourceSha!=='string'||!/^[a-f0-9]{64}$/.test(sourceSha)||hash(bytes)!==sourceSha)throw status(400,'PREVIEW_SOURCE');
   const wav=readPcmWav(bytes);
   if(wav.rate!==rate||wav.channels!==1||wav.format!==1||wav.bits!==16||wav.frames<rate/2||wav.frames>maxSamples)
    throw status(400,'PREVIEW_PCM_BOUNDS');
   active=true;const ticket=++generation;let next;
   try{
    const prior=current;current=null;await release(prior);
    const dir=await mkdtemp(path.join(tmpdir(),'jwoo-live-'));
    next={id:randomUUID(),dir,sourceSha,frames:wav.frames,controlFrames:Math.floor(wav.frames/480)+1,revision:0,cursor:0,worker:null};
    const file=path.join(dir,'source.f32'),pcm=Buffer.alloc(wav.frames*4);
    for(let i=0;i<wav.frames;i++)pcm.writeFloatLE(wav.sample(i),i*4);
    await writeFile(file,pcm,{mode:0o600,flag:'wx'});
    if(closed||generation!==ticket)throw status(409,'PREVIEW_RETIRED');
    next.worker=runWorker(executable,file);
    if(await next.worker.line()!=='READY '+next.frames+' '+next.controlFrames)throw Error('unexpected preview worker source');
    if(closed||generation!==ticket)throw status(409,'PREVIEW_RETIRED');
    current=next;next=null;
    return {epoch:current.id,rate,frames:current.frames,sourceSha:current.sourceSha};
   }finally{try{await release(next);}finally{active=false;}}
  },
  async step(m){
   check();
   if(!m||!integer(m.blocks,1,8)||Object.keys(m).some(k=>!['epoch','blocks','edit'].includes(k)))throw status(400,'PREVIEW_COMMAND');
   const s=find(m.epoch),e=m.edit;
   if(e!==undefined&&e!==null){
    if(!e||Object.keys(e).sort().join(',')!=='cents,revision,start,wet'||!integer(e.revision,s.revision+1,2**31-1)||
      !integer(e.start,0,s.controlFrames-1)||!Array.isArray(e.cents)||!Array.isArray(e.wet)||
      !integer(e.cents.length,1,Math.min(128,s.controlFrames-e.start))||e.cents.length!==e.wet.length||
      !e.cents.every(v=>Number.isFinite(v)&&Math.abs(v)<=600)||!e.wet.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
     throw status(400,'PREVIEW_EDIT');
   }
   active=true;
   try{
    const start=s.cursor,pull='PULL '+m.blocks;
    // The subprocess reads commands in order. Send a bounded edit and its
    // first pull together so one extra pipe round-trip is not on the deadline.
    if(e){
     const control=['CONTROL',e.revision,e.start,e.cents.length,...e.cents.flatMap((v,i)=>[v.toFixed(5),e.wet[i].toFixed(5)])].join(' ');
     s.worker.write(control+'\n'+pull);
     const ack=await s.worker.line();
     const [tag,rev,fed,...extra]=ack.split(' ');
     if(tag!=='OK'||+rev!==e.revision||!integer(+fed,0,s.controlFrames)||extra.length)throw Error('invalid preview acknowledgement');
     s.revision=e.revision;
    }else s.worker.write(pull);
    const [tag,rev,cursor,n,fed,...extra]=(await s.worker.line()).split(' '),count=+n;
    if(tag!=='PCM'||+rev!==s.revision||+cursor!==start||!integer(count,0,Math.min(m.blocks*quantum,s.frames-start))||
       (count%quantum&&start+count!==s.frames)||!integer(+fed,0,s.controlFrames)||extra.length)throw Error('misaligned preview audio');
    const pcm=await s.worker.bytes(count*4);s.cursor+=count;
    return {epoch:s.id,revision:s.revision,start,pcm};
   }catch(error){if(current===s){current=null;await release(s);}throw error;}
   finally{active=false;}
  },
  async stop(id){check();const s=find(id);active=true;current=null;try{await release(s);}finally{active=false;}},
  async close(){closed=true;++generation;const s=current;current=null;await release(s);}
 };
}
