// Desktop experimental renderer. Requests are serialized, and only the newest
// control snapshot is sent when the audio queue needs replenishing.
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from './vocal-live-pitch.js';
import {readPcmWav} from './vocal-workflow.js';

const RATE=48000,HOP=480,QUANTUM=128,REFRESH=96;
// Electron's app-window request policy rejects data scripts. Keep a same-origin asset.
export const previewWorklet=new URL('./vocal-pcm-preview-worklet.js?no-inline',import.meta.url);
export function validatePreviewWav(source,analysis,sampleRate){
 const wav=readPcmWav(source.bytes);
 if(wav.rate!==RATE||wav.channels!==1||wav.format!==1||wav.bits!==16||
  wav.frames<RATE/2||wav.frames>12*RATE||analysis.samples!==wav.frames||analysis.rate!==RATE||
  analysis.frames.length!==Math.ceil(wav.frames/HOP)||sampleRate!==RATE)
  throw Error('실시간 미리듣기는 48 kHz 모노 0.5–12초 음원만 지원합니다.');
 return wav;
}
const json={'Content-Type':'application/json'};
export function createPcmPreview({request,source,analysis,context,onClock=()=>{},onDone=()=>{},onError=()=>{},onMetrics=()=>{},queueFrames=1536,urgentRefill=false,
 prepare=()=>Promise.all([context.audioWorklet.addModule(previewWorklet.href),context.resume()]),
 makeNode=epoch=>new AudioWorkletNode(context,'jwoo-desktop-pcm-preview',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{epoch}})
}){
 if(queueFrames!==1024&&queueFrames!==1536)throw Error('실시간 미리듣기 큐 설정 오류');
 const low=queueFrames===1024?768:1024;
 const wav=validatePreviewWav(source,analysis,context.sampleRate);
 const controls=createLivePitchControls({analysis,plan:source.plan,sourceSha256:analysis.sourceSha256});
 let epoch,node,read=0,write=0,update=0,sent=-1,wire=0,sentStart=-REFRESH,playing=false,ended=false,closed=false;
 let operation,shutdown;
 let pulls=0,peakStepMs=0,minQueuedAtRefill=queueFrames,lateRefills=0;
 function metrics(){onMetrics({pulls,peakStepMs,minQueuedAtRefill,lateRefills,clockFrames:read});}

 const post=(path,body,headers=json)=>request('/preview/'+path,{method:'POST',body,headers});
 const send=(type,fields={},transfer=[])=>node.port.postMessage({type,epoch,...fields},transfer);
 const unexpected=()=>Error('실시간 미리듣기 오디오 응답이 맞지 않습니다.');
 function close(){
  if(shutdown)return shutdown;
  closed=true;metrics();
  if(node){node.port.onmessage=null;node.disconnect();node.port.close();}
  return shutdown=(async()=>{
   try{await operation;}catch{/* the native operation has already failed */}
   if(epoch){try{await post('close',JSON.stringify({epoch}));}catch{/* local engine may have exited */}}
  })();
 }
 function fail(error){if(!closed){void close();onError(error);}}
 function fill(){
  const credit=write-read;
  const urgent=urgentRefill&&playing&&update!==sent&&credit<=queueFrames-QUANTUM;
  if(closed||ended||operation||!node||credit>low&&!urgent)return;
  const blocks=Math.min(8,Math.ceil((queueFrames-credit)/QUANTUM)),start=Math.floor(write/HOP);
  let edit;
  if(start<analysis.frames.length&&(update!==sent||start-sentStart>=REFRESH)){
   const patch=controls.window(start,Math.min(MAX_LIVE_PITCH_FRAMES,analysis.frames.length-start));
   edit={revision:++wire,start,cents:Array.from(patch.cents),wet:Array.from(patch.wet)};
   sent=update;sentStart=start;
  }
  const startMs=performance.now(),queued=write-read,refilling=playing;
  if(refilling)minQueuedAtRefill=Math.min(minQueuedAtRefill,queued);
  operation=(async()=>{
   const res=await post('step',JSON.stringify({epoch,blocks,...(edit?{edit}:{})}));
   if(closed)return;
   if(!res.ok||res.headers.get('x-jwoo-epoch')!==epoch||res.headers.get('x-jwoo-start')!==String(write)||
    res.headers.get('x-jwoo-revision')!==String(wire))throw unexpected();
   const size=Number(res.headers.get('content-length'));
   const expected=Math.min(blocks*QUANTUM,wav.frames-write);
   if(!Number.isInteger(size)||size<0||size%4||size/4>expected)throw unexpected();
   const data=await res.arrayBuffer();
   if(closed)return;
   if(data.byteLength!==size)throw unexpected();
   const elapsed=performance.now()-startMs;
   pulls++;peakStepMs=Math.max(peakStepMs,elapsed);
   if(refilling&&elapsed>queued*1000/RATE)lateRefills++;
   if(pulls%24===0)metrics();
   const count=size/4;
   if(count!==expected)throw Error('실시간 미리듣기가 음원 끝까지 도달하지 못했습니다.');
   if(count){
    const pcm=new Float32Array(data),view=new DataView(data);
    for(let i=0;i<count;i++){const sample=view.getFloat32(i*4,true);if(!Number.isFinite(sample)||Math.abs(sample)>1)throw unexpected();pcm[i]=sample;}
    send('pcm',{start:write,pcm},[data]);write+=count;
   }
   if(write===wav.frames){ended=true;send('end',{frames:write});}
   if(!playing&&(write>=queueFrames||ended)){playing=true;send('start');}
  })();
  operation.then(()=>{operation=null;fill();},error=>{operation=null;fail(error);});
 }
 return {
  update(edits){if(closed||ended)return false;if(!controls.update(update+1,edits))return false;++update;if(urgentRefill)fill();return true;},
  start(){
   if(operation||closed||node)throw Error('실시간 미리듣기는 한 번만 시작할 수 있습니다.');
   operation=(async()=>{
    await prepare();
    if(closed)return;
    const res=await post('open',source.bytes,{'Content-Type':'audio/wav','X-JWOO-Source-SHA':analysis.sourceSha256});
    if(!res.ok)throw Error('실시간 미리듣기 준비 실패 ('+res.status+')');
    const opened=await res.json();
    if(typeof opened.epoch==='string'&&/^[a-f0-9-]{36}$/.test(opened.epoch))epoch=opened.epoch;
    if(closed)return;
    if(!epoch||opened.frames!==wav.frames||opened.rate!==RATE||opened.sourceSha!==analysis.sourceSha256)throw unexpected();
    node=makeNode(epoch);
    node.port.onmessage=({data:m})=>{
     if(closed||m?.epoch!==epoch)return;
     if(m.type==='error'){const e=Error(m.reason==='underrun'?'실시간 미리듣기 오디오가 끊겼습니다.':'실시간 미리듣기 오디오 순서가 맞지 않습니다.');e.code=m.reason==='underrun'?'underrun':'protocol';e.frame=m.read;fail(e);return;}
     if(m.type==='done'){void close();onDone();return;}
     if(m.type==='clock'&&Number.isInteger(m.read)&&m.read>=read&&m.read<=write){
      read=m.read;onClock(read/RATE);fill();
     }
    };
    node.onprocessorerror=()=>fail(Error('실시간 미리듣기 렌더러 오류'));
    node.connect(context.destination);
   })();
   return operation.then(()=>{operation=null;fill();return !closed;},error=>{operation=null;fail(error);return false;});
  },close
 };
}
