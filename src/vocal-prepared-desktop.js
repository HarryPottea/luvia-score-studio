// Included only by the explicitly opted-in Desktop review build.
// Load the loopback artifact once, and only request source features before play.
import {makeWorldFixture} from '../research/live-audio/world-wasm-adapter.mjs';

const directory='/assets/jwoo-prepared-preview/';
let modulePromise=null;
function loadModule(){
 if(!modulePromise)
  modulePromise=WebAssembly.compileStreaming(fetch(directory+'renderer.wasm',{credentials:'omit',cache:'no-store',redirect:'error'}))
   .catch(e=>{modulePromise=null;throw e;});
 return modulePromise;
}
export function createPreparedDesktopPreview(options){
 const {request,source,analysis,context,onError}=options;
 if(location.origin!=='http://127.0.0.1:19474'||globalThis.jwooDesktop?.active!==true)
  throw Error('실험 재생은 로컬 데스크톱에서만 사용할 수 있습니다.');
 let delegate=null,pending=null,closed=false,started=false,startAt=options.startAt;
 const aborter=new AbortController();
 return {
  update(edits){if(closed)return false;if(delegate)return delegate.update(edits);pending=edits;return true;},
  seek(t){if(closed||!Number.isFinite(t))return false;if(delegate)return delegate.seek(t);startAt=t;return true;},
  async start(){
   if(started||closed)return false;started=true;
   try{
    const resume=context.resume();
    const [module,res]=await Promise.all([
     loadModule(),
     request('/preview/prepare',{method:'POST',headers:{'Content-Type':'audio/wav','X-JWOO-Source-SHA':analysis.sourceSha256},
      body:source.bytes,signal:aborter.signal}),
     resume
    ]);
    if(closed)return false;
    if(!res.ok||res.headers.get('X-JWOO-Source-SHA')!==analysis.sourceSha256)throw Error('실시간 재생 분석을 준비하지 못했습니다.');
    const packed=await res.arrayBuffer();if(closed)return false;
    delegate=makeWorldFixture(module,packed,directory+'worklet.js')({...options,startAt});
    if(pending&&!delegate.update(pending))throw Error('실시간 미리듣기 보정값이 잘못되었습니다.');
    pending=null;return await delegate.start();
   }catch(e){if(!closed)onError(e);return false;}
  },
  async close(){if(closed)return;closed=true;pending=null;aborter.abort();await delegate?.close();}
 };
}
