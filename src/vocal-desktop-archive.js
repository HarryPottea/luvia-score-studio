// Desktop-only in-memory safety buffer. Never return archived audio as current.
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
  list(){return [...entries,...(stale?[stale]:[])];},
  get(id){return entries.find(x=>x.id===id)||(stale?.id===id?stale:null);},
  release(id){const i=entries.findIndex(x=>x.id===id);if(i>=0){entries.splice(i,1);return true;}if(stale?.id===id){stale=null;return true;}return false;}
 };
}
