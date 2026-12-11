import {previewWorklet,validatePreviewWav} from './vocal-pcm-preview.js';
import {normalizeEdits} from './vocal-tuning.js';

// Browser code never sees the Desktop launch credential. Electron's existing
// exact-origin request policy must authorize each worker request or it fails.
export function createThreadedPcmPreview({engineOrigin,source,analysis,context,queueFrames=1536,steadyBatch,creditDriven=true,onClock=()=>{},onDone=()=>{},onError=()=>{},onMetrics=()=>{}}){
 validatePreviewWav(source,analysis,context.sampleRate);
 let worker,node,edits=[],closing=false,starting=false,shutdown,resolveStart,resolveClose,finished=false;
 function end(){
  if(finished)return;
  finished=true;worker?.terminate();worker=null;resolveClose?.();
 }
 function close(){
  if(shutdown)return shutdown;
  closing=true;resolveStart?.(false);
  if(node){node.onprocessorerror=null;node.disconnect();node.port.close();node=null;}
  shutdown=new Promise(resolve=>{resolveClose=resolve;});
  if(!worker){end();return shutdown;}
  worker.postMessage({type:'close'});
  const timer=setTimeout(end,6600);void shutdown.then(()=>clearTimeout(timer));return shutdown;
 }
 function fail(error){if(!closing){void close();onError(error);}}
 function fromWorker({data:m}){
  if(m?.type==='closed'){end();return;}
  if(m?.type==='metrics'){onMetrics(m.value);return;}
  if(closing)return;
  try{
   if(m?.type==='mount'&&!node&&/^[a-f0-9-]{36}$/.test(m.epoch)&&m.port instanceof MessagePort){
    node=new AudioWorkletNode(context,'jwoo-desktop-pcm-preview',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{epoch:m.epoch}});
    node.port.onmessage=({data})=>{if(data?.type==='error')fail(Error('실시간 미리듣기 채널 연결 오류'));};
    node.onprocessorerror=()=>fail(Error('실시간 미리듣기 렌더러 오류'));
    node.port.postMessage({type:'attach',epoch:m.epoch,port:m.port,flow:m.flow},[m.port]);node.connect(context.destination);
   }else if(m?.type==='started'&&node)resolveStart?.(true);
   else if(m?.type==='clock'&&Number.isFinite(m.sec))onClock(m.sec);
   else if(m?.type==='done'){void close();onDone();}
   else if(m?.type==='failure'){const e=Error(m.message);e.code=m.code;e.frame=m.frame;fail(e);}
   else throw Error('실시간 미리듣기 작업 응답 오류');
  }catch(e){fail(e);}
 }
 return {
  update(next){
   if(closing)return false;
   edits=normalizeEdits(next,source.plan.notes.length);
   worker?.postMessage({type:'edit',edits});return true;
  },
  async start(){
   if(starting||closing)throw Error('실시간 미리듣기는 한 번만 시작할 수 있습니다.');
   starting=true;
   try{
    await Promise.all([context.audioWorklet.addModule(previewWorklet.href),context.resume()]);
    if(closing)return false;
    worker=new Worker(new URL('./vocal-pcm-pull-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=fromWorker;
    worker.onerror=worker.onmessageerror=()=>{fail(Error('실시간 미리듣기 작업 실행 오류'));end();};
    const result=new Promise(resolve=>{resolveStart=resolve;});
    worker.postMessage({type:'init',engineOrigin,source:{bytes:source.bytes,plan:source.plan},analysis,queueFrames,steadyBatch,creditDriven,edits});
    const timer=setTimeout(()=>fail(Error('실시간 미리듣기 준비 시간 초과')),7600);
    try{return await result;}finally{clearTimeout(timer);}
   }catch(e){fail(e);return false;}
  },close
 };
}
