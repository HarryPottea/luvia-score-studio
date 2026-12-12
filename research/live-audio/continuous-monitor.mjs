// Continuous candidate transport. One AudioContext and one worklet node;
// only active + next bounded feature slots, never a full-song edited WAV.
import {readPcmWav} from '../../src/vocal-workflow.js';
import {prepareMonitorPcm} from '../../src/vocal-monitor-source.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../../src/vocal-live-pitch.js';
import {parsePreparedWorld} from './world-wasm-core.mjs';
export function createContinuousMonitor({source,analysis,context,module,initial,prepareNext,onClock,onDone,onError,initialEdits}){
 const model=createLivePitchControls({analysis,plan:source.plan,sourceSha256:analysis.sourceSha256});
 let node=null,closed=false,active=null,next=null,loading=false,revision=1,edits=initialEdits||[],tag=0,settle=null,timer=null,started=false;
 model.update(revision,edits);
 const dispose=s=>s?.dispose?.();
 function close(){if(closed)return;closed=true;clearTimeout(timer);settle?.(false);settle=null;dispose(active);dispose(next);if(node){node.port.postMessage({type:'close'});node.port.onmessage=null;node.disconnect();node.port.close();node=null;}}
 function fail(e){if(!closed){close();onError(e instanceof Error?e:Error(e));}}
 function lane(s){
  const count=Math.ceil((s.window.last-s.window.first)/(analysis.rate/100)),offset=s.window.first/(analysis.rate/100);
  const cents=new Float32Array(count),wet=new Float32Array(count),formants=new Float32Array(count),gains=new Float32Array(count);
  for(let i=0;i<count;i+=MAX_LIVE_PITCH_FRAMES){const x=model.window(offset+i,Math.min(MAX_LIVE_PITCH_FRAMES,count-i));cents.set(x.cents,i);wet.set(x.wet,i);formants.set(x.formants,i);gains.set(x.gains,i);}
  return {cents,wet,formants,gains};
 }
 async function flush(s){
  if(!s||s.busy||!s.ready||closed||s.retired)return;
  s.busy=true;
  try{
   while(!closed&&!s.retired&&s.sent!==revision){
    const rev=revision,controls=lane(s),patches=s.timingBuilder?await s.timingBuilder(rev,edits):[];
    if(closed||s.retired)return;if(rev!==revision)continue;
    const message={type:'edit',slot:s.id,revision:rev,...controls,timingPatches:patches};
    node.port.postMessage(message,[...Object.values(controls).map(a=>a.buffer),...patches.flatMap(p=>p.clip?[p.clip.buffer]:[])]);
    s.sent=rev;
    if(s===active&&!started){started=true;node.port.postMessage({type:'start',slot:s.id,frame:s.window.begin,tag});}
   }
  }catch(e){if(!s.retired)fail(e);}finally{s.busy=false;}
 }
 function install(s){
  const w=s.window,actual=parsePreparedWorld(s.packed),wav=readPcmWav(s.monitorBytes),pcm=prepareMonitorPcm(wav),eps=wav.rate===48000?0:2**-22;
  if(actual.samples!==pcm.length||w.end>actual.samples||w.begin%128||w.end<actual.samples&&w.end%128||!actual.source.every((v,i)=>Number.isFinite(v)&&Math.abs(v-pcm[i])<=eps))throw Error('연속 재생 원본 불일치');
  s.id=w.offset;s.sent=0;s.ready=false;s.busy=false;s.retired=false;
  const transfer=[s.packed];if(s.mix)transfer.push(s.mix.left.buffer,s.mix.right.buffer);
  node.port.postMessage({type:'prepare',slot:s.id,prepared:s.packed,mix:s.mix,begin:w.begin,end:w.end,terminal:w.cut===analysis.samples},transfer);
 }
 async function prefetch(){
  if(closed||loading||next||!active||active.window.cut===analysis.samples)return;
  loading=true;
  try{
   const s=await prepareNext(active.window);if(closed){dispose(s);return;}next=s;install(s);
  }catch(e){fail(e);}finally{loading=false;}
 }
 return {
  continuous:true,range:null,
  update(value){if(closed||!model.update(revision+1,value))return false;revision++;edits=value;node?.port.postMessage({type:'revision',revision});void flush(active);void flush(next);return true;},
  seek(t){
   if(closed||!active||!Number.isFinite(t))return false;
   const local=Math.floor((t*48000-active.id)/128)*128;
   if(local<0||local>=active.window.end)return false;
   tag++;node.port.postMessage({type:'seek',slot:active.id,frame:local,tag});return true;
  },
  async start(){
   if(closed||node)return false;
   try{
    await Promise.all([context.audioWorklet.addModule('/assets/jwoo-prepared-preview/continuous-worklet.js'),context.resume()]);
    if(closed)return false;
    node=new AudioWorkletNode(context,'jwoo-world-research',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[initial.mix?2:1],processorOptions:{module}});
    node.onprocessorerror=()=>fail('연속 실시간 오디오 처리 실패');
    const first=new Promise(r=>settle=r);timer=setTimeout(()=>fail('연속 실시간 재생 준비 시간 초과'),25000);
    node.port.onmessage=({data:m})=>{
     if(closed)return;
     if(m.type==='ready'){const s=[active,next].find(s=>s?.id===m.slot);if(s){s.ready=true;void flush(s);}}
     if(m.type==='first'){clearTimeout(timer);settle?.(true);settle=null;if(m.tag===tag)onClock(m.samples/48000);void prefetch();}
     if(m.type==='clock'&&m.tag===tag)onClock(m.samples/48000);
     if(m.type==='handoff'){
      if(!next||next.id!==m.slot){fail('연속 재생 구간 순서 오류');return;}
      active.retired=true;dispose(active);active=next;next=null;void prefetch();
     }
     if(m.type==='done'){if(m.samples!==Math.ceil(analysis.samples*48000/analysis.rate))fail('연속 실시간 재생 조기 종료');else onDone();}
     if(m.type==='render-gap'){fail(Error('연속 재생 콜백 공백 · '+m.samples));return;}
     if(m.type==='fail'||m.type==='reject')fail(Error('연속 실시간 재생 실패 · '+(m.reason??'DSP')+' · '+(m.samples??m.slot)));
    };
    node.connect(context.destination);active=initial;install(active);node.port.postMessage({type:'revision',revision});return await first;
   }catch(e){fail(e);return false;}
  },close
 };
}
