// Experimental Desktop-only refill loop. PCM and sample credits travel directly
// between this dedicated worker and the AudioWorklet, not through UI paint events.
import {createPcmPreview} from './vocal-pcm-preview.js';

const origins=new Set(['http://127.0.0.1:19470','http://127.0.0.1:19473']);
const paths=new Set(['/preview/open','/preview/step','/preview/close']);
let pump,closing=false,clock=-1280;
const tell=(type,fields={},transfer=[])=>self.postMessage({type,...fields},transfer);
function failed(e){tell('failure',{message:e?.message||'실시간 미리듣기 작업 오류',code:e?.code,frame:e?.frame});}
self.onmessage=async({data:m})=>{
 if(closing)return;
 try{
  if(m?.type==='init'&&!pump){
   if(!origins.has(m.engineOrigin)||!(m.source?.bytes instanceof Uint8Array))throw Error('실시간 엔진 연결 주소 또는 원본 오류');
   const request=(route,{method,headers,body})=>{
    if(method!=='POST'||!paths.has(route))throw Error('실시간 미리듣기 요청 범위 오류');
    return fetch(m.engineOrigin+route,{method,headers,body,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(route==='/preview/open'?6000:1600)});
   };
   const creditDriven=m.creditDriven!==false;
   const flow=creditDriven?{target:m.queueFrames,batch:m.steadyBatch??(m.queueFrames===1024?256:512)}:null;
   pump=createPcmPreview({request,source:m.source,analysis:m.analysis,context:{sampleRate:48000},queueFrames:m.queueFrames,steadyBatch:m.steadyBatch,urgentRefill:true,creditDriven,
    prepare:()=>Promise.resolve(),
    makeNode(epoch){const channel=new MessageChannel();tell('mount',{epoch,flow,port:channel.port2},[channel.port2]);
     return {port:channel.port1,connect(){},disconnect(){}};},
    onClock(sec){const frame=Math.round(sec*48000);if(frame>=clock+256){clock=frame;tell('clock',{sec});}},
    onMetrics:value=>tell('metrics',{value}),
    onDone(){const end=m.analysis.samples;if(clock<end)tell('clock',{sec:end/48000});tell('done');},
    onError:failed
   });
   if(m.edits?.length)pump.update(m.edits);
   if(await pump.start()&&!closing)tell('started');
  }else if(m?.type==='edit'&&pump)pump.update(m.edits);
  else if(m?.type==='close'){
   closing=true;await pump?.close();tell('closed');
  }else throw Error('실시간 미리듣기 작업 순서 오류');
 }catch(e){failed(e);}
};
