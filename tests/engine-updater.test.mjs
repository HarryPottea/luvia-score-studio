import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {createUpdater,TARGET} from '../vocal-engine/engine-updater.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('signed full payload transaction, tamper, failure and rollback',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'jwoo-update-')),where=path.join(root,'EngineUpdates'),keys=generateKeyPairSync('ed25519');
 const names=['package.json','src/vocal-core.js','vocal-engine/server.mjs','vocal-engine/desktop-entry.mjs',process.platform==='win32'?'runtime/node.exe':'runtime/node',process.platform==='win32'?'engine/JwooRender.exe':'engine/JwooRender'];
 const make=(version)=>{const chunks=names.map(n=>Buffer.from(version+':'+n));const m=Buffer.from(JSON.stringify({version,target:TARGET,total:chunks.reduce((n,b)=>n+b.length,0),files:names.map((p,i)=>({path:p,bytes:chunks[i].length,sha256:hash(chunks[i]),executable:i>=4}))}));return {manifest:m,signature:sign(null,m,keys.privateKey),source:Readable.from(chunks),chunks};};
 try{
  const u=await createUpdater(where,keys.publicKey);assert.equal(await u.active(),null);
  let a=make(52);await assert.rejects(u.prepare({...a,signature:Buffer.alloc(64)}),/SIGNATURE/);
  a=make(52);await assert.rejects(u.prepare({...a,source:Readable.from([Buffer.from('wrong')])}),/TRUNCATED|HASH/);
  a=make(52);const c=await u.prepare(a);await assert.rejects(u.activate(c,async()=>false),/PROBE/);assert.equal(await u.active(),null);
  await u.activate(c,async()=>true);assert.equal((await u.active()).version,52);
  a=make(53);const d=await u.prepare(a);await u.activate(d,async()=>true);assert.equal((await u.active()).version,53);
  await writeFile(path.join(d.payload,'package.json'),'tampered');await assert.rejects(u.active(),/CORRUPT/);
  assert.equal((await u.rollback()).version,52);assert.equal((await u.state()).highest,53);await assert.rejects(u.prepare(make(53)),/REPLAY/);
  assert.equal(await u.rollback(),null);assert.equal((await u.state()).highest,53);
  console.log('PASS_STAGE4_SIGNED_ENGINE_TRANSACTION signature=true probe=true rollback=true replay=true corrupt=true syntheticPayload=true');
 }finally{await rm(root,{recursive:true,force:true});}
});
