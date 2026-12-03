// Signed, immutable full engine payloads. Stable native launcher/bootstrap is
// outside the updated payload. Trust anchor must be provisioned at release build.
import path from 'node:path';
import {mkdir,lstat,readFile,open,rename,rm,readdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,verify,randomUUID} from 'node:crypto';
export const BASE=51,TARGET=process.platform+'-'+process.arch,MAX=2*1024**3;
const hex=/^[a-f0-9]{64}$/,slotPattern=/^[1-9][0-9]*-[a-f0-9-]{36}$/;
const digest=async p=>{const h=createHash('sha256');for await(const b of createReadStream(p))h.update(b);return h.digest('hex');};
async function stat(p){try{return await lstat(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function dir(p){await mkdir(p,{recursive:true,mode:0o700});const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('UNSAFE_UPDATE_DIRECTORY');}
async function syncFile(p,data){const h=await open(p,'wx',0o600);try{await h.writeFile(data);await h.sync();}finally{await h.close();}}
function safePath(n){return typeof n==='string'&&n.length<=240&&/^(?:engine|runtime|src|licenses|vocal-engine)\/[A-Za-z0-9_. /+@()-]+$/.test(n)&&n.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x)&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(x))||n==='package.json';}
export function parseManifest(bytes,signature,key){
 if(!Buffer.isBuffer(bytes)||bytes.length>1024*1024||!Buffer.isBuffer(signature)||signature.length!==64||!key||!verify(null,bytes,key,signature))throw Error('BAD_UPDATE_SIGNATURE');
 const m=JSON.parse(bytes.toString('utf8'));
 if(Object.keys(m).sort().join(',')!=='files,target,total,version'||m.target!==TARGET||!Number.isSafeInteger(m.version)||m.version<=BASE||!Array.isArray(m.files)||m.files.length<5||m.files.length>10000)throw Error('BAD_UPDATE_MANIFEST');
 let sum=0;const seen=new Set();
 for(const f of m.files){
  if(Object.keys(f).sort().join(',')!=='bytes,executable,path,sha256'||!safePath(f.path)||seen.has(f.path.toLowerCase())||!Number.isSafeInteger(f.bytes)||f.bytes<0||f.bytes>512*1024**2||!hex.test(f.sha256)||typeof f.executable!=='boolean')throw Error('BAD_UPDATE_FILE');
  seen.add(f.path.toLowerCase());sum+=f.bytes;
  if(sum>MAX)throw Error('UPDATE_TOO_LARGE');
 }
 for(const f of m.files){const parts=f.path.toLowerCase().split('/');for(let i=1;i<parts.length;i++)if(seen.has(parts.slice(0,i).join('/')))throw Error('UPDATE_PATH_COLLISION');}
 for(const n of ['package.json','vocal-engine/desktop-entry.mjs','vocal-engine/server.mjs','src/vocal-core.js',process.platform==='win32'?'runtime/node.exe':'runtime/node',process.platform==='win32'?'engine/JwooRender.exe':'engine/JwooRender'])if(!m.files.some(f=>f.path===n))throw Error('UPDATE_PAYLOAD_INCOMPLETE');
 if(sum!==m.total||sum<1)throw Error('UPDATE_SIZE_MISMATCH');return m;
}
export async function createUpdater(root,publicKey){
 if(!path.isAbsolute(root)||path.basename(root)!=='EngineUpdates')throw Error('INVALID_UPDATE_ROOT');
 await dir(root);await dir(path.join(root,'versions'));
 const stateFile=path.join(root,'active.json');
 function slotDir(slot){if(!slotPattern.test(slot))throw Error('INVALID_UPDATE_SLOT');return path.join(root,'versions',slot);}
 async function state(){const st=await stat(stateFile);if(!st)return {active:null,previous:null,highest:BASE};if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('INVALID_UPDATE_STATE');const x=JSON.parse(await readFile(stateFile,'utf8'));if(Object.keys(x).sort().join(',')!=='active,highest,previous'||![x.active,x.previous].every(v=>v===null||typeof v==='string'&&slotPattern.test(v))||!Number.isSafeInteger(x.highest)||x.highest<BASE||[x.active,x.previous].some(v=>v&&Number(v.split('-')[0])>x.highest))throw Error('INVALID_UPDATE_STATE');return x;}
 async function pointer(x){const tmp=path.join(root,'.active-'+randomUUID());try{await syncFile(tmp,JSON.stringify(x));await rename(tmp,stateFile);}finally{await rm(tmp,{force:true}).catch(()=>{});}}
 async function verifySlot(slot){
  const p=slotDir(slot),st=await lstat(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error('UNSAFE_SLOT');
  const m=await readFile(path.join(p,'manifest.json')),sig=await readFile(path.join(p,'manifest.sig')),parsed=parseManifest(m,sig,publicKey);
  if(Number(slot.split('-')[0])!==parsed.version)throw Error('WRONG_SLOT_VERSION');
  const payload=path.join(p,'payload'),expected=new Set(parsed.files.map(f=>f.path));
  const pstat=await lstat(payload);if(!pstat.isDirectory()||pstat.isSymbolicLink())throw Error('UNSAFE_PAYLOAD');
  async function walk(d){for(const e of await readdir(d,{withFileTypes:true})){const f=path.join(d,e.name),rel=path.relative(payload,f).split(path.sep).join('/'),s=await lstat(f);if(s.isSymbolicLink())throw Error('UNSAFE_PAYLOAD');if(s.isDirectory())await walk(f);else if(!s.isFile()||!expected.delete(rel))throw Error('UNEXPECTED_UPDATE_FILE');}}
  await walk(payload);if(expected.size)throw Error('MISSING_UPDATE_FILE');
  for(const f of parsed.files){const p=path.join(payload,...f.path.split('/')),s=await lstat(p);if(s.size!==f.bytes||await digest(p)!==f.sha256||(process.platform!=='win32'&&f.executable&&(s.mode&0o111)===0))throw Error('UPDATE_CORRUPT');}
  return {slot,version:parsed.version,payload};
 }
 let busy=false;
 async function prepare({manifest,signature,source,signal}){
  if(busy)throw Error('UPDATE_BUSY');busy=true;
  let p,success=false,h;
  try{
   const m=parseManifest(manifest,signature,publicKey),old=await state();if(m.version<=old.highest)throw Error('UPDATE_REPLAY');
   signal?.throwIfAborted();const slot=m.version+'-'+randomUUID();p=slotDir(slot);await mkdir(p,{mode:0o700});
   const payload=path.join(p,'payload');await mkdir(payload,{mode:0o700});
   const iterator=source[Symbol.asyncIterator]();let chunk=Buffer.alloc(0),offset=0,ended=false;
   try{
    for(const f of m.files){
     const dest=path.join(payload,...f.path.split('/'));await mkdir(path.dirname(dest),{recursive:true,mode:0o700});h=await open(dest,'wx',f.executable?0o700:0o600);
     const sum=createHash('sha256');let remaining=f.bytes;
     while(remaining){signal?.throwIfAborted();if(offset===chunk.length){const next=await iterator.next();if(next.done){ended=true;throw Error('UPDATE_TRUNCATED');}chunk=Buffer.from(next.value);offset=0;if(!chunk.length)continue;}
      const n=Math.min(remaining,chunk.length-offset),part=chunk.subarray(offset,offset+n);sum.update(part);let pos=0;while(pos<n){const w=await h.write(part,pos,n-pos,null);if(!w.bytesWritten)throw Error('UPDATE_WRITE_FAILED');pos+=w.bytesWritten;}remaining-=n;offset+=n;
     }
     await h.sync();await h.close();h=null;if(sum.digest('hex')!==f.sha256)throw Error('UPDATE_HASH_MISMATCH');
    }
    if(offset!==chunk.length)throw Error('UPDATE_EXTRA_BYTES');
    while(!ended){const next=await iterator.next();if(next.done){ended=true;break;}if(next.value.length)throw Error('UPDATE_EXTRA_BYTES');}
   }finally{if(!ended)await iterator.return?.();}
   await syncFile(path.join(p,'manifest.json'),manifest);await syncFile(path.join(p,'manifest.sig'),signature);
   const candidate=await verifySlot(slot);signal?.throwIfAborted();success=true;return candidate;
  }finally{await h?.close().catch(()=>{});if(p&&!success)await rm(p,{recursive:true,force:true});busy=false;}
 }
 async function activate(candidate,probe){
  if(busy)throw Error('UPDATE_BUSY');busy=true;
  try{const fresh=await verifySlot(candidate.slot),old=await state();if(fresh.version<=old.highest)throw Error('UPDATE_REPLAY');if(!await probe(fresh.payload))throw Error('UPDATE_PROBE_FAILED');await verifySlot(fresh.slot);await pointer({active:fresh.slot,previous:old.active,highest:fresh.version});return fresh;}finally{busy=false;}
 }
 async function rollback(){if(busy)throw Error('UPDATE_BUSY');busy=true;try{const old=await state();if(!old.active)return null;const prev=old.previous?await verifySlot(old.previous):null;await pointer({active:old.previous,previous:null,highest:old.highest});return prev;}finally{busy=false;}}
 return {state,prepare,activate,rollback,active:async()=>{const s=await state();return s.active?verifySlot(s.active):null;}};
}
