// Browser-only save broker. Never claims a browser download has reached disk.
const types=Object.freeze({
 wav:{mime:'audio/wav',ext:'.wav',label:'WAV 음원'},
 midi:{mime:'audio/midi',ext:'.mid',label:'MIDI'},
 zip:{mime:'application/zip',ext:'.zip',label:'ZIP 패키지'},
 ustx:{mime:'text/yaml',ext:'.ustx',label:'OpenUtau 프로젝트'},
 json:{mime:'application/json',ext:'.json',label:'J-WOO 프로젝트'},
 session:{mime:'application/octet-stream',ext:'.jwoo',label:'J-WOO 음원 프로젝트'},
 musicxml:{mime:'application/vnd.recordare.musicxml+xml',ext:'.musicxml',label:'MusicXML 악보'}
});
const reserved=/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i;
export function safeSaveName(title,kind,suffix=''){
 const t=Object.hasOwn(types,kind)?types[kind]:null;if(!t)throw Error('지원하지 않는 저장 형식');
 const clean=v=>String(v??'').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');
 let stem=clean(title).replace(/\.(musicxml|xml|mxl|wav|midi?|zip|ustx|json)$/i,'').replace(/[. ]+$/g,'')||'J-WOO';
 const tag=clean(suffix);
 stem=Array.from(stem).slice(0,64).join('')+(tag?'-'+Array.from(tag).slice(0,48).join(''):'');
 // Bound UTF-8 byte length for typical Windows/macOS filesystems.
 const encoder=new TextEncoder();while(encoder.encode(stem+t.ext).length>220)stem=Array.from(stem).slice(0,-1).join('');
 stem=stem.replace(/[. ]+$/g,'')||'J-WOO';
 if(reserved.test(stem))stem='_'+stem;
 return stem+t.ext;
}
export function canChooseLocation(env=globalThis){return env.isSecureContext===true&&typeof env.showSaveFilePicker==='function';}
export function saveResultText(r){
 if(r.state==='saved')return '저장 및 내용 검증 완료 · '+r.name;
 if(r.state==='download-requested')return '다운로드 요청 완료 · '+r.name+' · 브라우저 다운로드 목록에서 저장 여부와 위치를 확인하세요.';
 if(r.state==='cancelled')return '저장을 취소했습니다. 자동으로 다시 다운로드하지 않습니다.';
 if(r.state==='write-uncertain')return '파일 저장 결과를 확인할 수 없습니다 · '+r.name+' · 선택한 위치를 확인하세요. 자동 재시도하지 않습니다.';
 if(r.state==='verification-failed')return '파일 쓰기는 종료되었으나 저장 내용 검증 실패 · '+r.name+' · 파일을 확인한 후 다시 저장하세요.';
 return '저장 실패 · '+r.message;
}
async function verifyBlob(a,b){
 if(a.size!==b.size)return false;
 const chunk=1024*1024;
 for(let start=0;start<a.size;start+=chunk){
  const end=Math.min(a.size,start+chunk),[x,y]=await Promise.all([a.slice(start,end).arrayBuffer(),b.slice(start,end).arrayBuffer()]);
  const u=new Uint8Array(x),v=new Uint8Array(y);for(let i=0;i<u.length;i++)if(u[i]!==v[i])return false;
 }
 return true;
}
export function createFileSaver(env=globalThis){
 let busy=false;
 // Called directly from the user's click. The picker opens before async preparation
 // so browsers that require transient user activation can grant a destination.
 async function save({title,kind,suffix='',mode='download',produce,guard=()=>true}){
  if(busy)return {state:'failed',message:'다른 저장 작업이 진행 중입니다.'};
  busy=true;let writable=null,committed=false,closing=false,name='파일';
  try{
   const t=types[kind];name=safeSaveName(title,kind,suffix);
   if(typeof produce!=='function'||!['download','choose'].includes(mode))throw Error('저장 요청 오류');
   if(!guard())throw Error('작업 내용이 변경되었습니다.');
   let handle=null;
   if(mode==='choose'){
    if(!canChooseLocation(env))throw Error('이 브라우저는 저장 위치 선택을 지원하지 않습니다. 기본 다운로드를 사용하세요.');
    handle=await env.showSaveFilePicker({suggestedName:name,types:[{description:t.label,accept:{[t.mime]:[t.ext]}}],excludeAcceptAllOption:true});
    if(typeof handle?.name!=='string'||!handle.name.toLowerCase().endsWith(t.ext))throw Error('선택한 파일의 확장자가 일치하지 않습니다.');
    name=handle.name;
   }
   if(!guard())throw Error('작업 내용이 변경되었습니다.');
   const content=await produce();
   if(!guard())throw Error('작업 내용이 변경되어 저장을 차단했습니다.');
   if(content==null)throw Error('저장할 내용이 없습니다.');
   const blob=new Blob([content],{type:t.mime});if(!blob.size)throw Error('빈 파일은 저장하지 않습니다.');
   if(handle){
    writable=await handle.createWritable();
    if(!guard())throw Error('작업 내용이 변경되었습니다.');
    await writable.write(blob);
    if(!guard())throw Error('작업 내용이 변경되었습니다.');
    closing=true;await writable.close();committed=true;writable=null;
    if(!await verifyBlob(blob,await handle.getFile()))return {state:'verification-failed',name,bytes:blob.size};
    return {state:'saved',name,bytes:blob.size};
   }
   const url=env.URL.createObjectURL(blob);let a;
   try{a=env.document.createElement('a');a.href=url;a.download=name;a.hidden=true;env.document.body.append(a);a.click();}
   finally{a?.remove();env.setTimeout(()=>env.URL.revokeObjectURL(url),60000);}
   return {state:'download-requested',name,bytes:blob.size};
  }catch(e){
   if(writable)try{await writable.abort();}catch{}
   if(committed)return {state:'verification-failed',name};
   if(closing)return {state:'write-uncertain',name};
   if(e?.name==='AbortError')return {state:'cancelled'};
   return {state:'failed',message:e?.message||'알 수 없는 오류'};
  }finally{busy=false;}
 }
 return {save,busy:()=>busy};
}
export const fileSaver=createFileSaver();
