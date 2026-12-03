// Stage 0 technical compatibility only. No published models/audio, no production profile.
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,writeFile,readFile,stat,readdir,rm} from 'node:fs/promises';
import {createWriteStream,createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import {buildUstx,validatePlan,secondsAt,STYLES} from '../src/vocal-core.js';
import {validateRenderedWav} from './wav-gate.mjs';
const revision='5b161e662396ff9d2a770d01e97e762169975f1b';
const sha='c948c1faad088fad358a7227018a7d096d530cbf86840b53eb606278f9eb8cd9',bytes=451343533;
const [renderer,flag]=process.argv.slice(2);
if(process.env.CI!=='true'||flag!=='--ci-stage0-official-chiaki'||!path.isAbsolute(renderer||''))throw Error('Isolated CI only');
const root=await mkdtemp(path.join(tmpdir(),'jwoo-stage0-v17-'));
const archive=path.join(root,'Chiaki.zip'),data=path.join(root,'Data'),run=promisify(execFile);
const opts={env:{...process.env,JWOO_ENGINE_DATA:data,JWOO_ENGINE_CACHE:path.join(root,'cache')},timeout:240000,maxBuffer:1024*1024};
const digest=async p=>{const h=createHash('sha256');for await(const b of createReadStream(p))h.update(b);return h.digest('hex');};
async function get(start,signal){
 let u=new URL(start);
 for(let i=0;i<8;i++){
  if(u.protocol!=='https:'||u.username||u.password||u.port||!(u.hostname==='huggingface.co'||u.hostname.endsWith('.huggingface.co')||u.hostname.endsWith('.hf.co')))throw Error('Unexpected official download host');
  const r=await fetch(u,{redirect:'manual',signal});
  if([301,302,303,307,308].includes(r.status)){const next=r.headers.get('location');await r.body?.cancel();if(!next)throw Error('Missing redirect');u=new URL(next,u);continue;}
  if(!r.ok||!r.body)throw Error('Official HTTP '+r.status);
  return r;
 }
 throw Error('Too many redirects');
}
try{
 const url='https://huggingface.co/chiakic/chiaki-diffsinger/resolve/'+revision+'/Chiaki.zip';
 const r=await get(url,AbortSignal.timeout(900000));
 let received=0;const h=createHash('sha256');
 await pipeline(Readable.fromWeb(r.body),new Transform({transform(c,_,cb){received+=c.length;if(received>bytes)return cb(Error('Archive size exceeds pin'));h.update(c);cb(null,c);}}),createWriteStream(archive,{flags:'wx',mode:0o600}));
 assert.equal(received,bytes);assert.equal(h.digest('hex'),sha);
 console.log(JSON.stringify({status:'PASS_PINNED_OFFICIAL_DOWNLOAD',platform:process.platform,arch:process.arch,revision,sha,bytes}));
 const list=async()=>JSON.parse((await run(renderer,['list'],opts)).stdout);
 assert.deepEqual(await list(),[]);
 // Invalid checksum must reject without publishing any singer.
 await assert.rejects(run(renderer,['install-voice',archive,'0'.repeat(64)],opts));
 assert.deepEqual(await list(),[]);
 await run(renderer,['install-voice',archive,sha],opts);
 const found=await list();
 assert.equal(found.length,1);const model=found[0];
 assert.match(model.name,/chiaki/i);assert.equal(model.singerType,'DiffSinger');
 const bankPath=path.join(data,'Singers','bank-'+sha);
 const files=async (p)=>{const out=[];for(const e of await readdir(p,{withFileTypes:true})){const f=path.join(p,e.name);if(e.isDirectory())out.push(...await files(f));else if(e.isFile())out.push([path.relative(bankPath,f),await digest(f)]);else throw Error('Unexpected bank entry');}return out.sort((a,b)=>a[0].localeCompare(b[0]));};
 const before=await files(bankPath);assert.ok(before.length>0);
 await assert.rejects(run(renderer,['install-voice',archive,sha],opts));
 assert.deepEqual(await files(bankPath),before);assert.deepEqual(await list(),found);
 console.log(JSON.stringify({status:'PASS_NATIVE_INSTALL_AND_REJECTION',platform:process.platform,model:model.name,bankFiles:before.length,wrongHashRejected:true,duplicatePreserved:true}));
 const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1440,duration:480,tone:64,lyric:'나'}]});
 const input=path.join(root,'test.ustx'),output=path.join(root,'test.wav');
 await writeFile(input,buildUstx(plan,{id:model.id,expressions:[]},STYLES.neutral),{flag:'wx'});
 try{
  const result=await run(renderer,['render',input,output],{...opts,env:{...opts.env,JWOO_STAGE0_DIAGNOSTICS:'1'},timeout:550000});
  for(const line of result.stderr.split(/\r?\n/))if(/^STAGE0_(UPSTREAM|PHONEME_STATE|UNOBSERVED_TASK) /.test(line))console.log(line.slice(0,2500));
 }catch(error){
  for(const line of String(error.stderr||'').split(/\r?\n/))if(/^STAGE0_(UPSTREAM|PHONEME_STATE|UNOBSERVED_TASK) /.test(line))console.log(line.slice(0,2500));
  throw Error('Native v1.7 render failed; diagnostic state above; exit='+String(error.code));
 }
 assert.ok((await stat(output)).size<=160*1024*1024);
 const wav=validateRenderedWav(await readFile(output),secondsAt(plan,1920),secondsAt(plan,1920));
 console.log(JSON.stringify({status:'PASS_V17_REAL_NATIVE_WAV',platform:process.platform,arch:process.arch,model:model.name,bytes:wav.length,sha256:createHash('sha256').update(wav).digest('hex'),audition:'NOT_VERIFIED',credit:'Vocal: Chiaki',releaseAuthorized:false}));
}finally{await rm(root,{recursive:true,force:true});}
