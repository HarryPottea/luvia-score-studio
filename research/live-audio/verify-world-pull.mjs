// Real PCM subprocess fixture; no physical output or app integration.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const bin=resolve(process.argv[2]), rate=48000, dir=await mkdtemp(join(tmpdir(),'jwoo-pull-'));
let child;
try {
 const source=Buffer.alloc(rate*4*4);
 for(let i=0;i<rate*4;i++){
  const phase=2*Math.PI*220*i/rate;
  source.writeFloatLE(.16*Math.sin(phase)+.02*Math.sin(phase*2),i*4);
 }
 const path=join(dir,'fixture.f32');await writeFile(path,source);
 child=spawn(bin,[path],{stdio:['pipe','pipe','pipe'],windowsHide:true});
 const exit=once(child,'close');
 let err='';child.stderr.on('data',b=>err+=b);
 const stream=child.stdout[Symbol.asyncIterator]();let pending=Buffer.alloc(0);
 async function grow(){const k=await stream.next();if(k.done)throw Error('worker closed: '+err);pending=Buffer.concat([pending,k.value]);}
 async function line(){while(pending.indexOf(10)<0)await grow();const n=pending.indexOf(10),out=pending.subarray(0,n).toString();pending=pending.subarray(n+1);return out;}
 async function bytes(n){while(pending.length<n)await grow();const out=pending.subarray(0,n);pending=pending.subarray(n);return out;}
 assert.match(await line(),/^READY 192000 /);
 const pcm=[],turns=[],rt=[];let cursor=0,fed=0,revision=0;
 async function pull(until){
  while(cursor<until*rate){
   const start=performance.now();child.stdin.write('PULL 4\n');
   const [kind,rev,first,count,next]=(await line()).split(' ');
   assert.equal(kind,'PCM');assert.equal(+rev,revision);assert.equal(+first,cursor);
   assert.equal(+count,512);assert.ok(+next>=fed);
   const floats=await bytes(+count*4);rt.push(performance.now()-start);
   for(let i=0;i<floats.length;i+=4){const x=floats.readFloatLE(i);assert.ok(Number.isFinite(x)&&Math.abs(x)<=1);pcm.push(x);}
   fed=+next;cursor+=+count;
  }
 }
 async function patch(cents){
  child.stdin.write('PATCH '+(++revision)+' '+Math.floor(cursor/480)+' 100 '+Array(100).fill(cents).join(' ')+'\n');
  assert.equal(await line(),'OK '+revision+' '+fed);
  turns.push({at:cursor/rate,submittedAheadMs:Math.max(0,fed*10-cursor/rate*1000),cents});
 }
 await pull(.6);await patch(200);await pull(1.15);await patch(-200);await pull(1.72);await patch(0);await pull(2.32);
 function hz(a,b){
  const xs=[];for(let i=Math.ceil(a*rate);i<b*rate;i++)if(pcm[i-1]<=0&&pcm[i]>0)xs.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
  assert.ok(xs.length>12);const ps=xs.slice(1).map((x,i)=>x-xs[i]).sort((a,b)=>a-b);return rate/ps[Math.floor(ps.length/2)];
 }
 const pitches=[hz(.25,.45),hz(.8,1.04),hz(1.35,1.58),hz(1.95,2.18)];
 const changes=pitches.map(x=>1200*Math.log2(x/pitches[0]));
 [0,200,-200,0].forEach((x,i)=>assert.ok(Math.abs(x-changes[i])<15,JSON.stringify(changes)));
 assert.deepEqual(await readFile(path),source);
 child.stdin.end('PATCH 2 0 1 100\n');
 const [code]=await exit;assert.equal(code,2);assert.match(err,/stale revision/);
 rt.sort((a,b)=>a-b);
 console.log(JSON.stringify({pitches,changes,turns,childRoundTripP95Ms:rt[Math.ceil(rt.length*.95)-1],physicalLatencyMeasured:false}));
}finally{
 if(child?.exitCode===null)child.kill();
 await rm(dir,{recursive:true,force:true});
}
