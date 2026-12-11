import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,stat,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readPcmWav,encodePcm16} from '../src/vocal-workflow.js';
import {validatePlan} from '../src/vocal-core.js';
import {TIMING_VERSION,timingAnchors,validateTiming,initialSegments,expandTiming} from '../src/vocal-timing.js';
const run=promisify(execFile),hash=b=>createHash('sha256').update(b).digest('hex');
export function createTimingService(executable){
 if(!path.isAbsolute(executable))throw Error('Absolute timing executable required');
 const cache=new Map(),limit=32*1024*1024;let used=0,epoch=0;
 return {clear(){cache.clear();used=0;epoch++;},async transform({meta,bytes}){
  if(!meta||Object.keys(meta).sort().join(',')!=='plan,segments,sourceSha256,version'||meta.version!==TIMING_VERSION||hash(bytes)!==meta.sourceSha256)throw Error('Timing source mismatch');
  const plan=validatePlan(meta.plan),a=readPcmWav(bytes);if(a.format!==1||a.bits!==16||a.channels!==1||a.rate<16000||a.rate>96000||a.rate%100)throw Error('PCM16 mono required');
  const segments=validateTiming(meta.segments,plan,a.rate,a.frames),changed=expandTiming(segments,initialSegments(plan,a.rate,a.frames)).filter(s=>s.at!==s.start||s.length!==s.end-s.start);
  let hits=0,misses=0;const ticket=epoch,deadline=performance.now()+110000;
  if(!changed.length)return {wav:bytes,hits,misses};
  const out=new Float32Array(a.frames);for(let i=0;i<a.frames;i++)out[i]=a.sample(i);
  const fade=Math.max(1,Math.round(a.rate*.005));
  // Erase only changed source regions. Destination replacement may occupy rests;
  // never overlap another note's destination. Manual anchors are dry PCM:
  // do not mix back a second onset/coda at a moved or shortened source edge.
  for(const s of changed){if(Object.hasOwn(s,'protectHead')){out.fill(0,s.start,s.end);continue;}for(let i=s.start;i<s.end;i++){const edge=Math.min(1,(i-s.start)/fade,(s.end-1-i)/fade);out[i]*=1-edge;}}
  const dir=await mkdtemp(path.join(tmpdir(),'jwoo-time-'));
  try{
   for(const s of changed){
    if(performance.now()>=deadline)throw Error('Timing deadline exceeded');
    const n=s.end-s.start,manual=Object.hasOwn(s,'protectHead');let clip;
    if(n===s.length){clip=new Float32Array(n);for(let i=0;i<n;i++)clip[i]=a.sample(s.start+i);}
    else{
     const [head,tail]=timingAnchors(s,a.rate),inputN=n-head-tail,outputN=s.length-head-tail;
     const key=[TIMING_VERSION,meta.sourceSha256,a.rate,s.start,s.end,head,tail,outputN].join(':');
     let middle=cache.get(key);
     if(middle){hits++;cache.delete(key);cache.set(key,middle);}
     else{
      misses++;const input=path.join(dir,'region.f32'),output=path.join(dir,'stretched.f32'),raw=Buffer.allocUnsafe(inputN*4);
      for(let i=0;i<inputN;i++)raw.writeFloatLE(a.sample(s.start+head+i),4*i);
      await writeFile(input,raw,{mode:0o600});await run(executable,['--stretch',input,output,String(a.rate),String(outputN)],{timeout:Math.max(1,Math.min(30000,Math.floor(deadline-performance.now()))),maxBuffer:1024*1024,windowsHide:true});
      if((await stat(output)).size!==outputN*4)throw Error('Unexpected stretch size');
      const b=await readFile(output);middle=new Float32Array(outputN);for(let i=0;i<outputN;i++){const v=b.readFloatLE(i*4);if(!Number.isFinite(v))throw Error('Invalid stretch sample');middle[i]=v;}
      if(ticket===epoch&&middle.byteLength<=limit){while(used+middle.byteLength>limit&&cache.size){const k=cache.keys().next().value;used-=cache.get(k).byteLength;cache.delete(k);}cache.set(key,middle);used+=middle.byteLength;}
     }
     clip=new Float32Array(s.length);for(let i=0;i<head;i++)clip[i]=a.sample(s.start+i);for(let i=0;i<tail;i++)clip[s.length-tail+i]=a.sample(s.end-tail+i);
     clip.set(middle,head);
     // Blend the stretched inner edges into original adjacent vowel samples.
     const f=Math.min(fade,head,tail,Math.floor(middle.length/2));
     for(let i=0;i<f;i++){const u=(i+1)/(f+1);clip[head+i]=a.sample(s.start+head+i)*(1-u)+clip[head+i]*u;const j=s.length-tail-1-i;clip[j]=a.sample(s.end-tail-1-i)*(1-u)+clip[j]*u;}
    }
    for(let i=0;i<clip.length;i++){
     const u=manual?1:Math.min(1,(i+1)/fade,(clip.length-i)/fade),j=s.at+i,v=out[j]*(1-u)+clip[i]*u;
     if(!Number.isFinite(v)||v>32767/32768+.0000001||v< -1.0000001)throw Error('Timing peak exceeds PCM range');out[j]=v;
    }
   }
   return {wav:encodePcm16({rate:a.rate,channels:1,frames:a.frames,sample:i=>out[i]}),hits,misses};
  }finally{await rm(dir,{recursive:true,force:true});}
 }};
}
