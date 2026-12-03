// One approved browser session per managed desktop, persistent hash only.
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {readFile,lstat,open,rename,rm} from 'node:fs/promises';
import path from 'node:path';
const hash=s=>createHash('sha256').update(s).digest('hex');
const valid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export async function createSessionStore(file,{now=Date.now}={}){
 if(!path.isAbsolute(file)||path.basename(file)!=='browser-session.json')throw Error('Invalid session location');
 let record=null,mutating=false;
 try{const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>1024)throw Error('Invalid session file');const r=JSON.parse(await readFile(file,'utf8'));if(r!==null&&(!valid(r.hash)||!Number.isSafeInteger(r.expires)))throw Error('Invalid session record');record=r;}catch(e){if(e.code!=='ENOENT')throw e;}
 const matches=token=>!mutating&&valid(token)&&record&&now()<record.expires&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(record.hash,'hex'));
 async function save(next){
  if(mutating)throw Error('Session change busy');mutating=true;const tmp=file+'.'+randomUUID()+'.new';
  try{const f=await open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(next));await f.sync();}finally{await f.close();}await rename(tmp,file);record=next;}finally{mutating=false;await rm(tmp,{force:true}).catch(()=>{});}
 }
 return {matches,async issue(){const token=randomBytes(32).toString('hex');await save({hash:hash(token),expires:now()+30*24*60*60*1000});return token;},async revoke(token){if(!matches(token))return false;await save(null);return true;}};
}
