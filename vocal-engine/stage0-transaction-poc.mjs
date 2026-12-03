// Stage 0 isolated technical proof, NOT a production updater.
// Single writer, immutable versions, signed exact manifest bytes, atomic pointer.
// No executable launch, production paths, remote keys, or OS service mutation.
import {mkdir,readFile,writeFile,rename,rm,open,stat} from 'node:fs/promises';
import {createWriteStream,createReadStream} from 'node:fs';
import {createHash,verify,randomUUID} from 'node:crypto';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
const MAX=16*1024*1024;
export const hash=b=>createHash('sha256').update(b).digest('hex');
const target=process.platform+'-'+process.arch;
function version(v){if(!Number.isSafeInteger(v)||v<1)throw Error('invalid version');return v;}
function location(root,v,slot){version(v);if(typeof slot!=='string'||!new RegExp('^'+String(v)+'-[a-f0-9-]{36}$').test(slot))throw Error('invalid slot');return path.join(root,'versions',slot);}
async function syncWrite(p,bytes){const f=await open(p,'wx',0o600);try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}}
export async function state(root){return JSON.parse(await readFile(path.join(root,'active.json'),'utf8'));}
async function pointer(root,s){const tmp=path.join(root,'.pointer-'+randomUUID());try{await syncWrite(tmp,JSON.stringify(s));await rename(tmp,path.join(root,'active.json'));}finally{await rm(tmp,{force:true});}}
async function digestFile(file){const h=createHash('sha256');for await(const b of createReadStream(file))h.update(b);return h.digest('hex');}
export async function initialize(root,bytes){await mkdir(root);await mkdir(path.join(root,'versions'));const slot='1-'+randomUUID();await mkdir(location(root,1,slot));await syncWrite(path.join(location(root,1,slot),'payload.bin'),bytes);await pointer(root,{active:1,activeSlot:slot,previous:null,previousSlot:null,highest:1,sha256:hash(bytes),previousSha256:null});}
export async function apply(root,{manifest,signature,publicKey,source,probe,signal,fault=()=>{}}){
 if(!Buffer.isBuffer(manifest)||manifest.length>4096||!Buffer.isBuffer(signature)||signature.length!==64||!verify(null,manifest,publicKey,signature))throw Error('invalid signature');
 const m=JSON.parse(manifest.toString('utf8'));
 if(Object.keys(m).sort().join(',')!=='bytes,sha256,target,version'||m.target!==target||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>MAX||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('invalid manifest');
 version(m.version);const old=await state(root);if(m.version<=old.highest)throw Error('version not newer');
 signal?.throwIfAborted();
 // An interrupted attempt is never adopted or overwritten.
 const slot=String(m.version)+'-'+randomUUID(),dir=location(root,m.version,slot);await mkdir(dir);let committed=false;
 try{
  const file=path.join(dir,'payload.bin');let n=0;const h=createHash('sha256');
  await pipeline(source,new Transform({transform(b,_,cb){try{signal?.throwIfAborted();fault('write');n+=b.length;if(n>m.bytes)throw Error('size exceeded');h.update(b);cb(null,b);}catch(e){cb(e);}}}),createWriteStream(file,{flags:'wx',mode:0o600}),{signal});
  if(n!==m.bytes||h.digest('hex')!==m.sha256)throw Error('payload mismatch');
  const f=await open(file,'r+');try{await f.sync();}finally{await f.close();}
  if(!(await probe(file)))throw Error('probe failed');
  signal?.throwIfAborted();fault('before-commit');
  await pointer(root,{active:m.version,activeSlot:slot,previous:old.active,previousSlot:old.activeSlot,highest:m.version,sha256:m.sha256,previousSha256:old.sha256});
  committed=true;
 }finally{if(!committed)await rm(dir,{recursive:true,force:true});}
}
export async function verifyActive(root){const s=await state(root);if(await digestFile(path.join(location(root,s.active,s.activeSlot),'payload.bin'))!==s.sha256)throw Error('active corrupted');return s;}
export async function rollback(root){const s=await verifyActive(root);if(s.previous===null)throw Error('no rollback');if(await digestFile(path.join(location(root,s.previous,s.previousSlot),'payload.bin'))!==s.previousSha256)throw Error('previous corrupted');await pointer(root,{active:s.previous,activeSlot:s.previousSlot,previous:null,previousSlot:null,highest:s.highest,sha256:s.previousSha256,previousSha256:null});return verifyActive(root);}
