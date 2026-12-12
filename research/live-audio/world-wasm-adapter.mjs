// Fixture-only adapter for the real editor gestures. No shipping imports.
import {readPcmWav} from '../../src/vocal-workflow.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../../src/vocal-live-pitch.js';
import {parsePreparedWorld} from './world-wasm-core.mjs';
import {prepareMonitorPcm} from '../../src/vocal-monitor-source.js';
export function makeWorldFixture(module,prepared,workletUrl=null){
 return ({source,analysis,context,startAt=0,controlOffset=0,monitorBytes=source.bytes,playback=null,mix=null,timingBuilder=null,onClock=()=>{},onDone=()=>{},onError=()=>{}})=>{
  const wav=readPcmWav(monitorBytes),original=readPcmWav(source.bytes),actual=parsePreparedWorld(prepared);
  const count=Math.ceil(wav.frames/(wav.rate/100));
  if(original.frames!==analysis.samples||original.rate!==analysis.rate||wav.rate!==original.rate||context.sampleRate!==48000||
     !Number.isInteger(controlOffset)||controlOffset<0||controlOffset+count>analysis.frames.length)
   throw Error('WORLD preview and editor source mismatch');
  const monitor=prepareMonitorPcm(wav),epsilon=wav.rate===48000?0:2**-22;
  if(monitor.length!==actual.samples||count>actual.controls||
     !actual.source.every((v,i)=>Number.isFinite(v)&&Math.abs(v-monitor[i])<=epsilon))
   throw Error('WORLD preview returned different monitor PCM');
  const model=createLivePitchControls({analysis,plan:source.plan,sourceSha256:analysis.sourceSha256});
  let node,closed=false,started=false,ready=false,revision=0,pending=null,building=false,transportStarted=false;
  const aligned=t=>Math.min(Math.floor((actual.samples-1)/128)*128,Math.floor(Math.max(0,t)*48000/128)*128);
  // The renderer processes 128-sample quanta. Range transport is explicitly
  // quantized to that lattice (at most one quantum at each boundary).
  const lower=playback?aligned(playback.start):0;
  const upper=playback?Math.min(actual.samples,Math.ceil(playback.end*48000/128)*128):actual.samples;
  if(playback&&(!Number.isFinite(playback.start)||!Number.isFinite(playback.end)||playback.start<0||playback.end>actual.samples/48000+1e-6||upper-lower<128))throw Error('Invalid prepared playback range');
  const bounded=t=>Math.max(lower,Math.min(aligned(t),Math.floor((upper-1)/128)*128));
  let target=bounded(startAt),positionTag=0,active=false;
  let resolveFirst=null,readyTimer=null;
  function settle(value){clearTimeout(readyTimer);readyTimer=null;const done=resolveFirst;resolveFirst=null;done?.(value);}
  function startTransport(){if(!transportStarted&&ready&&!closed){transportStarted=true;node.port.postMessage({type:'start',frame:target,tag:positionTag,lower,upper,loop:!!playback?.loop});}}
  function send(){
   if(!node||!ready||building)return;
   if(!pending){startTransport();return;}
   const item=pending;pending=null;
   const transmit=timingPatches=>{
    if(closed||item.revision!==revision)return;
    const {cents,wet,formants,gains}=item;
    const data={type:'edit',revision:item.revision,cents,wet,formants,gains};
    const transfer=[cents.buffer,wet.buffer,formants.buffer,gains.buffer];
    if(timingPatches){data.timingPatches=timingPatches;for(const p of timingPatches)if(p.clip)transfer.push(p.clip.buffer);}
    node.port.postMessage(data,transfer);startTransport();
   };
   if(!timingBuilder){transmit(null);return;}
   building=true;
   void timingBuilder(item.revision,item.edits).then(transmit).catch(fail).finally(()=>{building=false;if(!closed&&pending)send();});
  }
  async function close(){
   if(closed)return;closed=true;pending=null;settle(false);
   if(node){node.port.postMessage({type:'close'});node.port.onmessage=null;node.disconnect();node.port.close();node=null;}
  }
  function fail(reason){if(!closed){void close();onError(reason instanceof Error?reason:Error(reason));}}
  return {
   update(edits){
    if(closed||!model.update(revision+1,edits))return false;
    revision++;
    const cents=new Float32Array(count),wet=new Float32Array(count),formants=new Float32Array(count),gains=new Float32Array(count);
    for(let i=0;i<count;i+=MAX_LIVE_PITCH_FRAMES){
     const buf=model.window(controlOffset+i,Math.min(MAX_LIVE_PITCH_FRAMES,count-i));
     cents.set(buf.cents,i);wet.set(buf.wet,i);formants.set(buf.formants,i);gains.set(buf.gains,i);
    }
    pending={revision,edits,cents,wet,formants,gains};send();return true;
   },
   seek(t){
    if(closed||!Number.isFinite(t))return false;
    if(playback&&(t<playback.start||t>=playback.end))return false;
    target=bounded(t);positionTag++;
    if(ready&&transportStarted)node.port.postMessage({type:'seek',frame:target,tag:positionTag});
    return true;
   },
   async start(){
    if(started||closed)throw Error('WORLD fixture starts once');started=true;
    try{
     const url=workletUrl||new URL('./world-wasm-worklet.mjs',import.meta.url).href;
     await Promise.all([context.audioWorklet.addModule(url),context.resume()]);
     if(closed)return false;
     node=new AudioWorkletNode(context,'jwoo-world-research',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[mix?2:1],processorOptions:{module}});
     node.onprocessorerror=()=>fail('WORLD fixture audio processor failed');
     const first=new Promise(r=>{resolveFirst=r;});
     readyTimer=setTimeout(()=>fail('실시간 피치 재생 준비 시간을 초과했습니다.'),timingBuilder?25000:8000);
     node.port.onmessage=({data:m})=>{
      if(m?.type==='ready'&&!ready){ready=true;send();}
      if(m?.tag===positionTag&&m.type==='first'){active=true;onClock(m.samples/48000);settle(true);}
      if(m?.tag===positionTag&&['clock','loop'].includes(m.type)&&active&&Number.isInteger(m.samples))onClock(m.samples/48000);
      // Done is terminal even if a user seek was queued after the final
      // quantum. The UI already holds the requested cursor for the next Play.
      if(m?.type==='done'){if(m.samples===upper)onDone();else fail('WORLD fixture ended early');}
      if(m?.type==='fail'||m?.type==='reject')fail('WORLD fixture render or edit rejected at '+(m.samples??m.revision));
     };
     node.connect(context.destination);
     // Transfer ownership after comparing the packed source to local PCM.
     // processorOptions clones its contents; a 30-second pack is about 55 MB.
     node.port.postMessage({type:'prepare',prepared,mix},mix?[prepared,mix.left.buffer,mix.right.buffer]:[prepared]);return await first;
    }catch(e){fail(e);return false;}
   },close
  };
 };
}
