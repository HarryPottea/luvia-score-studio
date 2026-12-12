// Included only by the explicitly opted-in Desktop review build.
// Load the loopback artifact once, and only request source features before play.
import {makeWorldFixture} from '../research/live-audio/world-wasm-adapter.mjs';

import {monitorPreviewWindow} from './vocal-monitor-source.js';
import {encodePcm16,readPcmWav} from './vocal-workflow.js';
import {sha256} from './vocal-project.js';
import {prepareLiveBacking} from './vocal-live-backing.js';
import {timingPreviewPlan} from './vocal-timing-preview.js';
const directory='/assets/jwoo-prepared-preview/';
let modulePromise=null,stretchPromise=null;
function loadStretch(){if(!stretchPromise)stretchPromise=WebAssembly.compileStreaming(fetch(directory+'timing.wasm',{credentials:'omit',cache:'no-store',redirect:'error'})).catch(e=>{stretchPromise=null;throw e;});return stretchPromise;}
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
 let delegate=null,pending=null,closed=false,started=false,startAt=options.startAt??0,range=null,worker=null,cancelWorker=null;
 const wav=readPcmWav(source.bytes),initial=monitorPreviewWindow(wav,startAt,options.playback);
 if(initial.partial){range={start:initial.first/wav.rate,end:initial.last/wav.rate};}
 const aborter=new AbortController();
 return {
  update(edits){if(closed)return false;if(delegate)return delegate.update(edits);pending=edits;return true;},
  range,
  seek(t){if(closed||!Number.isFinite(t)||range&&(t<range.start||t>=range.end))return false;if(delegate)return delegate.seek(t-(range?.start??0));startAt=t;return true;},
  async start(){
   if(started||closed)return false;started=true;
   try{
    const resume=context.resume();
    // Keep the playback context activation inside the gesture, and attach
    // a rejection handler while the long source is being verified.
    void resume.catch(()=>{});
    let monitorBytes=source.bytes,monitorSha=analysis.sourceSha256;
    if(range){
     if(await sha256(source.bytes)!==analysis.sourceSha256)throw Error('실시간 재생 분석의 원본 불일치');
     if(closed)return false;
     const {first,last}=initial;
     monitorBytes=encodePcm16({rate:wav.rate,channels:1,frames:last-first,sample:i=>wav.sample(first+i)});
     monitorSha=await sha256(monitorBytes);
    }
    if(closed)return false;
    const [module,res]=await Promise.all([
     loadModule(),
     request('/preview/prepare',{method:'POST',headers:{'Content-Type':'audio/wav','X-JWOO-Source-SHA':monitorSha},
      body:monitorBytes,signal:aborter.signal}),
     resume
    ]);
    if(closed)return false;
    if(!res.ok||res.headers.get('X-JWOO-Source-SHA')!==monitorSha)throw Error('실시간 재생 분석을 준비하지 못했습니다.');
    const packed=await res.arrayBuffer();if(closed)return false;
    const offset=range?.start??0;
    const playback=options.playback?{...options.playback,start:options.playback.start-offset,end:options.playback.end-offset}:null;
    const mix=options.mix?prepareLiveBacking(options.mix.bytes,source.plan,options.mix,offset,Math.ceil((initial.last-initial.first)*48000/wav.rate)):null;
    let timingBuilder=null;
    if(options.timingSegments){
     const geometry=timingPreviewPlan(options.timingSegments,source.plan,wav,initial);
     if(geometry.patches.length){
      const stretchModule=await loadStretch(),packs=[];
      if(closed)return false;
      for(const [i,r] of geometry.packs.entries()){
       let data;
       if(i===0)data=packed.slice(0);
       else{
        const bytes=encodePcm16({rate:wav.rate,channels:1,frames:r.last-r.first,sample:n=>wav.sample(r.first+n)}),digest=await sha256(bytes);
        const res=await request('/preview/prepare',{method:'POST',headers:{'Content-Type':'audio/wav','X-JWOO-Source-SHA':digest},body:bytes,signal:aborter.signal});
        if(!res.ok||res.headers.get('X-JWOO-Source-SHA')!==digest)throw Error('시간 편집 원본 분석 실패');
        data=await res.arrayBuffer();
       }
       if(closed)return false;
       packs.push({data,offset:r.first/(wav.rate/100),count:Math.ceil((r.last-r.first)/(wav.rate/100))});
      }
      worker=new Worker(new URL('./vocal-timing-preview-worker.js',import.meta.url),{type:'module'});
      let settle=null;
      cancelWorker=()=>{const cb=settle;settle=null;cb?.reject(Error('시간 편집 미리듣기 종료'));};
      worker.onmessage=({data:m})=>{const cb=settle;settle=null;if(m.type==='error')cb?.reject(Error(m.message));else cb?.resolve(m);};
      worker.onerror=e=>{const cb=settle;settle=null;cb?.reject(Error(e.message||'시간 편집 작업 스레드 오류'));};
      const call=(message,transfer=[])=>new Promise((resolve,reject)=>{
       if(closed||settle){reject(Error('시간 편집 작업 상태 오류'));return;}
       const timer=setTimeout(()=>{settle=null;reject(Error('시간 편집 구간 준비 시간 초과'));},20000);
       settle={resolve:m=>{clearTimeout(timer);resolve(m);},reject:e=>{clearTimeout(timer);reject(e);}};
       try{worker.postMessage(message,transfer);}catch(e){const cb=settle;settle=null;cb.reject(e);}
      });
      await call({type:'init',module,stretchModule,analysis,plan:source.plan,packs,patches:geometry.patches},packs.map(x=>x.data));
      timingBuilder=async(revision,edits)=>{const m=await call({type:'build',revision,edits});if(m.type!=='patches'||m.revision!==revision)throw Error('시간 편집 버전 불일치');return m.patches;};
     }
    }
    if(closed)return false;
    delegate=makeWorldFixture(module,packed,directory+'worklet.js')({...options,mix,playback,timingBuilder,monitorBytes,controlOffset:initial.first/(wav.rate/100),startAt:startAt-offset,onClock:t=>options.onClock?.(t+offset)});
    if(pending&&!delegate.update(pending))throw Error('실시간 미리듣기 보정값이 잘못되었습니다.');
    pending=null;return await delegate.start();
   }catch(e){if(!closed)onError(e);return false;}
  },
  async close(){if(closed)return;closed=true;pending=null;aborter.abort();cancelWorker?.();worker?.terminate();worker=null;await delegate?.close();}
 };
}
