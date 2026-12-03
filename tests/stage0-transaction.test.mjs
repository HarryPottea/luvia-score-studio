import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm,stat,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {Readable} from 'node:stream';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {initialize,apply,verifyActive,rollback,hash} from '../vocal-engine/stage0-transaction-poc.mjs';
test('Stage0 real filesystem + Ed25519 fault gates (fixture payloads, not production installer)',{timeout:30000},async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'jwoo-txn-')),root=path.join(dir,'engine');
 const old=Buffer.from('old engine'),next=Buffer.from('new engine');
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const other=generateKeyPairSync('ed25519');
 const target=process.platform+'-'+process.arch;
 const signed=(over={},body=next)=>{const manifest=Buffer.from(JSON.stringify({bytes:body.length,sha256:hash(body),target,version:2,...over}));return {manifest,signature:sign(null,manifest,privateKey),publicKey,source:Readable.from([body]),probe:async p=>(await readFile(p)).equals(body)};};
 const unchanged=async()=>{const s=await verifyActive(root);assert.equal(s.active,1);assert.deepEqual(await readFile(path.join(root,'versions',s.activeSlot,'payload.bin')),old);assert.deepEqual(await readFile(path.join(dir,'models.json')),Buffer.from('original registry'));};
 const rejected=async(opts,pattern)=>{await assert.rejects(apply(root,opts),pattern);await unchanged();assert.equal((await readdir(path.join(root,'versions'))).length,1);};
 try{
  await initialize(root,old);await writeFile(path.join(dir,'models.json'),'original registry');
  await rejected({...signed(),publicKey:other.publicKey},/signature/);
  await rejected(signed({target:'wrong-architecture'}),/manifest/);
  await rejected(signed({version:1}),/version/);
  await rejected({...signed(),source:Readable.from([Buffer.from('bad engine')])},/payload mismatch/);
  async function* interrupted(){yield next.subarray(0,2);throw Error('connection interrupted');}
  await rejected({...signed(),source:Readable.from(interrupted())},/connection interrupted/);
  const controller=new AbortController();
  await rejected({...signed(),signal:controller.signal,fault:()=>controller.abort()},/abort/i);
  await rejected({...signed(),fault:phase=>{if(phase==='write')throw Object.assign(Error('injected disk full'),{code:'ENOSPC'});}},/disk full/);
  await rejected({...signed(),probe:async()=>false},/probe failed/);
  await rejected({...signed(),fault:phase=>{if(phase==='before-commit')throw Error('activation interrupted');}},/activation interrupted/);
  // Real process death before the commit: old pointer remains authoritative.
  const a=signed();const manifestPath=path.join(dir,'manifest'),sigPath=path.join(dir,'sig'),pubPath=path.join(dir,'pub'),bodyPath=path.join(dir,'body');
  await writeFile(manifestPath,a.manifest);await writeFile(sigPath,a.signature);await writeFile(pubPath,publicKey.export({type:'spki',format:'pem'}));await writeFile(bodyPath,next);
  const child=spawnSync(process.execPath,['--input-type=module','-e',
    'import {readFile} from "node:fs/promises";import {createPublicKey} from "node:crypto";import {Readable} from "node:stream";import {apply} from '+JSON.stringify(new URL('../vocal-engine/stage0-transaction-poc.mjs',import.meta.url).href)+';const [root,m,s,p,b]=process.argv.slice(1);await apply(root,{manifest:await readFile(m),signature:await readFile(s),publicKey:createPublicKey(await readFile(p)),source:Readable.from([await readFile(b)]),probe:async()=>true,fault:x=>{if(x==="before-commit")process.exit(77);}});',root,manifestPath,sigPath,pubPath,bodyPath],{timeout:10000,encoding:'utf8'});
  assert.equal(child.status,77,child.stderr);await unchanged();
  const slots=(await readdir(path.join(root,'versions'))).filter(x=>x.startsWith('2-'));assert.equal(slots.length,1);
  const orphan=path.join(root,'versions',slots[0],'payload.bin');assert.equal((await stat(orphan)).size,next.length);
  // Fresh attempt after process death; no manual deletion or orphan adoption.
  await apply(root,signed());const installed=await verifyActive(root);assert.equal(installed.active,2);assert.notEqual(installed.activeSlot,slots[0]);
  assert.deepEqual(await readFile(path.join(root,'versions',installed.activeSlot,'payload.bin')),next);assert.deepEqual(await readFile(orphan),next);
  await rollback(root);await unchanged();assert.equal((await verifyActive(root)).highest,2);
  await assert.rejects(apply(root,signed()),/version not newer/);
  console.log('PASS_STAGE0_SIGNED_TRANSACTION signature=true wrongTarget=true replay=true badHash=true interruptedStream=true cancelled=true injectedENOSPC=true failedProbe=true preCommitFailure=true realProcessExit=true freshRetryWithoutManualCleanup=true orphanPreserved=true rollback=true registryPreserved=true syntheticPayloadOnly=true');
 }finally{await rm(dir,{recursive:true,force:true});}
});
