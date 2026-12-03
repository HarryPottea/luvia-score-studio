// Test-only signed complete engine versions in disposable hosted CI.
// Version 53 intentionally fails on entry after real native/syntax probes.
// The installed, unmodified stable bootstrap must roll back to signed 52.
import path from 'node:path';
import {readFile,writeFile,readdir,lstat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
import {createUpdater,TARGET} from './engine-updater.mjs';
const [payloadArg,rootArg,flag]=process.argv.slice(2);
if(process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.env.JWOO_STAGE3_PACKAGE_TEST!=='1'||flag!=='--ci-signed-fallback')throw Error('CI only');
const root=await realpath(rootArg),runner=await realpath(process.env.RUNNER_TEMP),rel=path.relative(runner,root);
if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('Invalid fixture location');
const payload=await realpath(payloadArg),profile=path.join(root,'profile'),keys=generateKeyPairSync('ed25519'),run=promisify(execFile);
const publicPem=keys.publicKey.export({type:'spki',format:'pem'});await writeFile(path.join(root,'test-update-public.pem'),publicPem,{flag:'wx',mode:0o600});
const files=[];
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())await walk(f);else if(e.isFile()){const s=await lstat(f),h=createHash('sha256');for await(const b of createReadStream(f))h.update(b);files.push({path:path.relative(payload,f).split(path.sep).join('/'),bytes:s.size,sha256:h.digest('hex'),executable:!!(s.mode&0o111)});}else throw Error('Unsafe fixture');}}
for(const p of ['engine','runtime','src','licenses','vocal-engine'])await walk(path.join(payload,p));
const pj=await readFile(path.join(payload,'package.json'));files.push({path:'package.json',bytes:pj.length,sha256:createHash('sha256').update(pj).digest('hex'),executable:false});
const bad=Buffer.from('process.exit(17);\n');
const manager=await createUpdater(path.join(profile,'EngineUpdates'),keys.publicKey);
const probe=async p=>{const node=path.join(p,'runtime',process.platform==='win32'?'node.exe':'node'),engine=path.join(p,'engine',process.platform==='win32'?'JwooRender.exe':'JwooRender');await run(node,['--check',path.join(p,'vocal-engine','desktop-entry.mjs')],{timeout:20000});const r=await run(engine,['list'],{env:{...process.env,JWOO_ENGINE_DATA:path.join(root,'update-native-probe'),JWOO_ENGINE_CACHE:path.join(root,'update-cache')},timeout:120000,maxBuffer:1024*1024});return Array.isArray(JSON.parse(r.stdout));};
for(const version of [52,53]){
 const list=files.map(f=>version===53&&f.path==='vocal-engine/desktop-entry.mjs'?{...f,bytes:bad.length,sha256:createHash('sha256').update(bad).digest('hex')}:f);
 const manifest=Buffer.from(JSON.stringify({version,target:TARGET,total:list.reduce((n,f)=>n+f.bytes,0),files:list})),signature=sign(null,manifest,keys.privateKey);
 async function* stream(){for(const f of list){if(version===53&&f.path==='vocal-engine/desktop-entry.mjs'){yield bad;continue;}for await(const b of createReadStream(path.join(payload,...f.path.split('/'))))yield b;}}
 const candidate=await manager.prepare({manifest,signature,source:Readable.from(stream())});await manager.activate(candidate,probe);
}
const active=await manager.active();assert.equal(active.version,53);assert.equal((await manager.state()).highest,53);
console.log('PASS_STAGE5_SIGNED_FIXTURE active=53 previous=52 actualRuntime=true intentionalStartupFailure=true testKeyOnly=true');
