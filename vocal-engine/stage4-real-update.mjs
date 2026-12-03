// CI actual installed engine payload update, no production signing key.
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,readdir,lstat,rm,writeFile,readFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createUpdater,TARGET} from './engine-updater.mjs';
const [stage,flag]=process.argv.slice(2);
if(process.env.CI!=='true'||flag!=='--ci-stage4-update'||!path.isAbsolute(stage))throw Error('CI-only real update');
const root=await mkdtemp(path.join(tmpdir(),'jwoo-real-update-')),keys=generateKeyPairSync('ed25519'),run=promisify(execFile);
const files=[];
async function walk(p){for(const e of await readdir(p,{withFileTypes:true})){const f=path.join(p,e.name);if(e.isDirectory())await walk(f);else if(e.isFile()){const s=await lstat(f),h=createHash('sha256');for await(const b of createReadStream(f))h.update(b);files.push({path:path.relative(stage,f).split(path.sep).join('/'),bytes:s.size,sha256:h.digest('hex'),executable:!!(s.mode&0o111)});}else throw Error('unexpected source file');}}
try{
 for(const p of ['engine','runtime','src','licenses','vocal-engine'])await walk(path.join(stage,p));
 const pj=await readFile(path.join(stage,'package.json'));files.push({path:'package.json',bytes:pj.length,sha256:createHash('sha256').update(pj).digest('hex'),executable:false});
 const manifest=Buffer.from(JSON.stringify({version:52,target:TARGET,total:files.reduce((n,f)=>n+f.bytes,0),files})),signature=sign(null,manifest,keys.privateKey);
 async function* stream(){for(const f of files)for await(const b of createReadStream(path.join(stage,...f.path.split('/'))))yield b;}
 const updater=await createUpdater(path.join(root,'EngineUpdates'),keys.publicKey),candidate=await updater.prepare({manifest,signature,source:Readable.from(stream())});
 const profile=path.join(root,'model-profile');await writeFile(profile,'keep me');
 const probe=async p=>{const node=path.join(p,'runtime',process.platform==='win32'?'node.exe':'node'),engine=path.join(p,'engine',process.platform==='win32'?'JwooRender.exe':'JwooRender');await run(node,['--check',path.join(p,'vocal-engine','desktop-entry.mjs')],{timeout:20000});const r=await run(engine,['list'],{env:{...process.env,JWOO_ENGINE_DATA:path.join(root,'isolated-native')},timeout:120000,maxBuffer:1024*1024});return Array.isArray(JSON.parse(r.stdout));};
 await assert.rejects(updater.activate(candidate,async()=>false),/PROBE/);assert.equal(await updater.active(),null);
 await updater.activate(candidate,probe);const a=await updater.active();assert.equal(a.version,52);assert.ok(await probe(a.payload));assert.equal(await updater.rollback(),null);assert.equal((await updater.state()).highest,52);assert.equal(await readFile(profile,'utf8'),'keep me');
 console.log(JSON.stringify({status:'PASS_STAGE4_REAL_ENGINE_PAYLOAD',platform:process.platform,arch:process.arch,files:files.length,bytes:files.reduce((n,f)=>n+f.bytes,0),actualRuntime:true,actualNative:true,failedProbePreserved:true,rollback:true,profilePreserved:true,testKeyOnly:true,releaseAuthorized:false}));
}finally{await rm(root,{recursive:true,force:true});}
