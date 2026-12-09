// Desktop-only safety buffer. Archived audio is never returned as current.
import {sha256} from './vocal-project.js';
import {readPcmWav} from './vocal-workflow.js';
export function createDesktopAudioArchive(limit=2){
 if(!Number.isSafeInteger(limit)||limit<1||limit>4)throw Error('보관 한도 오류');
 const entries=[];let stale=null,sequence=0;
 return {
  get size(){return entries.length;},
  canReplace(activeEdited=false){return entries.length+(activeEdited?1:0)<limit;},
  preserve(result,snapshot,latest,edited){
   if(!result?.bytes)return null;
   const item={id:'archive-'+(++sequence),identity:result.identity,title:result.title||'이전 가창',source:result.bytes,latest:latest?.bytes||null,snapshot,edited:!!edited};
   if(edited){if(entries.length>=limit)throw Error('보호 음원 보관함이 가득 찼습니다. 먼저 저장하고 명시적으로 비워 주세요.');entries.push(item);}
   else stale=item;
   return item;
  },
  restore(items){
   if(entries.length||stale)throw Error('현재 보관함을 먼저 저장하고 명시적으로 비워 주세요.');
   if(!Array.isArray(items)||items.filter(x=>x.edited).length>limit||items.filter(x=>!x.edited).length>1)throw Error('보관 음원 수 한도');
   // Called only with validated checkpoint entries. Reallocate local IDs.
   for(const item of items){const row={...item,id:'archive-'+(++sequence)};if(row.edited)entries.push(row);else stale=row;}
  },
  list(){return [...entries,...(stale?[stale]:[])];},
  get(id){return entries.find(x=>x.id===id)||(stale?.id===id?stale:null);},
  release(id){const i=entries.findIndex(x=>x.id===id);if(i>=0){entries.splice(i,1);return true;}if(stale?.id===id){stale=null;return true;}return false;}
 };
}

// Explicit local checkpoint, independent of the active score and .jwoo format.
// Store immutable WAVs and opaque historical edit snapshots, not credentials,
// model weights, executable data, or a current project. Only verified WAV
// assets can be auditioned/exported; historical snapshots are not executable.
const LIMIT=256*1024*1024,META=32*1024*1024,SCHEMA='jwoo-archive-checkpoint-v1';
const fail=m=>{throw Error(m);};
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k.split(',').sort().join(',');
const hashOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function audio(bytes){if(!(bytes instanceof Uint8Array)||bytes.length>120*1024*1024)fail('보관 음원 크기 오류');const p=readPcmWav(bytes);if(p.format!==1||p.bits!==16||p.channels!==1)fail('보관 음원 PCM16 mono 필요');return p;}
export async function encodeArchiveCheckpoint(items){
 if(!Array.isArray(items)||!items.length||items.length>3||items.filter(x=>x.edited).length>2||items.filter(x=>!x.edited).length>1)fail('보관 음원 수 오류');
 const assets=[],ids=new Map();let size=0;
 const clean=items.map(e=>{audio(e.source);if(e.latest)audio(e.latest);return {identity:String(e.identity),title:String(e.title),source:e.source,latest:e.latest,snapshot:e.snapshot,edited:e.edited};});
 const json=JSON.stringify(clean,(_,value)=>{if(value instanceof Uint8Array){let i=ids.get(value);if(i===undefined){size+=value.byteLength;if(size>LIMIT||assets.length>=12)fail('보관함 256 MiB 한도');i=assets.length;ids.set(value,i);assets.push(value);}return {$archiveAsset:i};}return value;});
 const descriptors=[];for(const bytes of assets)descriptors.push({size:bytes.byteLength,sha256:await sha256(bytes)});
 const manifest=JSON.stringify({schema:SCHEMA,rows:JSON.parse(json),assets:descriptors}),meta=new TextEncoder().encode(manifest);
 if(meta.length>META||size+meta.length>LIMIT)fail('보관함 256 MiB 한도');
 return {manifest,digest:await sha256(meta),assets};
}
export async function decodeArchiveCheckpoint(record){
 if(!exact(record,'manifest,digest,assets')||typeof record.manifest!=='string'||record.manifest.length>META||!hashOk(record.digest)||!Array.isArray(record.assets)||record.assets.length>12)fail('보관함 형식 오류');
 const meta=new TextEncoder().encode(record.manifest);if(meta.length>META||await sha256(meta)!==record.digest)fail('보관함 메타데이터 손상');
 const m=JSON.parse(record.manifest);if(!exact(m,'schema,rows,assets')||m.schema!==SCHEMA||!Array.isArray(m.rows)||!m.rows.length||m.rows.length>3||!Array.isArray(m.assets)||m.assets.length!==record.assets.length)fail('보관함 목록 오류');
 let size=meta.length;
 for(let i=0;i<m.assets.length;i++){const a=m.assets[i],b=record.assets[i];if(!exact(a,'size,sha256')||!(b instanceof Uint8Array)||!Number.isSafeInteger(a.size)||a.size<=0||a.size!==b.length||!hashOk(a.sha256))fail('보관 음원 목록 오류');size+=b.length;if(size>LIMIT||await sha256(b)!==a.sha256)fail('보관 음원 해시 불일치');}
 const used=new Set();
 const rows=JSON.parse(JSON.stringify(m.rows),(_,v)=>{if(v&&typeof v==='object'&&Object.hasOwn(v,'$archiveAsset')){const i=v.$archiveAsset;if(!exact(v,'$archiveAsset')||!Number.isSafeInteger(i)||i<0||i>=record.assets.length)fail('보관 음원 참조 오류');used.add(i);return record.assets[i];}return v;});
 if(used.size!==record.assets.length||rows.filter(x=>x.edited).length>2||rows.filter(x=>!x.edited).length>1)fail('보관함 구성 오류');
 for(const e of rows){if(!exact(e,'identity,title,source,latest,snapshot,edited')||typeof e.identity!=='string'||!e.identity.length||e.identity.length>2*1024*1024||typeof e.title!=='string'||!e.title.length||e.title.length>1000||typeof e.edited!=='boolean'||(!e.edited&&e.snapshot!==null))fail('보관 항목 오류');const source=audio(e.source);if(e.latest!==null){const latest=audio(e.latest);if(latest.frames!==source.frames||latest.rate!==source.rate)fail('보관 출력 형식 불일치');}if(e.snapshot!==null&&!exact(e.snapshot,'analysis,pitch,timing'))fail('보관 이력 형식 오류');}
 return rows;
}
function openArchiveStore(){return new Promise((resolve,reject)=>{const r=indexedDB.open('jwoo-desktop-archive-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('checkpoint');r.onsuccess=()=>resolve(r.result);r.onerror=r.onblocked=()=>reject(Error('보관함 저장소를 열 수 없습니다.'));});}
export async function readArchiveCheckpoint(){const db=await openArchiveStore();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoint','readonly'),r=tx.objectStore('checkpoint').get('saved');let value=null;r.onsuccess=()=>{value=r.result??null;};tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(tx.error||Error('보관함 읽기 실패'));});}finally{db.close();}}
export async function writeArchiveCheckpoint(record,expectedDigest=null){await decodeArchiveCheckpoint(record);const db=await openArchiveStore();try{await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoint','readwrite'),store=tx.objectStore('checkpoint'),r=store.get('saved');let conflict=false;r.onsuccess=()=>{if((r.result?.digest??null)!==expectedDigest){conflict=true;tx.abort();return;}store.put(record,'saved');};tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(Error(conflict?'다른 창에서 보관함이 변경되었습니다. 다시 확인하세요.':'보관함 저장 실패 · 기존 체크포인트 유지'));});}finally{db.close();}}
