// Fixture-only dependency injected into the production gesture panel. No app
// entrypoint imports this; the release remains on its established transports.
import {readPcmWav} from '../../src/vocal-workflow.js';
import {createLivePitchControls,MAX_LIVE_PITCH_FRAMES} from '../../src/vocal-live-pitch.js';
import {prepareCycles,RATE} from './cycle-preview-core.mjs';
export function createCycleFixturePreview({source,analysis,context,onClock=()=>{},onDone=()=>{},onError=()=>{}}){
 const wav=readPcmWav(source.bytes);
 if(wav.rate!==RATE||wav.channels!==1||wav.bits!==16||wav.format!==1||wav.frames!==analysis.samples||context.sampleRate!==RATE)
  throw Error('research graph requires matching mono PCM16/48 kHz source');
 const pcm=Float32Array.from({length:wav.frames},(_,i)=>wav.sample(i)),prepared=prepareCycles(pcm,analysis.frames);
 const model=createLivePitchControls({analysis,plan:source.plan,sourceSha256:analysis.sourceSha256});
 let node,closed=false,started=false,revision=0,pending=null;
 function send(){
  if(!node||!pending)return;
  const {ratios,wet}=pending;
  node.port.postMessage({type:'edit',revision,ratios,wet},[ratios.buffer,wet.buffer]);pending=null;
 }
 function close(){
  if(closed)return Promise.resolve();
  closed=true;pending=null;
  if(node){node.port.onmessage=null;node.disconnect();node.port.close();node=null;}
  return Promise.resolve();
 }
 function fail(message){if(!closed){void close();onError(message instanceof Error?message:Error(message));}}
 return {
  update(edits){
   if(closed||!model.update(revision+1,edits))return false;
   revision++;
   const count=analysis.frames.length,ratios=new Float32Array(count),wet=new Float32Array(count);
   for(let start=0;start<count;start+=MAX_LIVE_PITCH_FRAMES){
    const w=model.window(start,Math.min(MAX_LIVE_PITCH_FRAMES,count-start));
    for(let i=0;i<w.cents.length;i++)ratios[start+i]=Math.pow(2,w.cents[i]/1200);
    wet.set(w.wet,start);
   }
   pending={ratios,wet};send();return true;
  },
  async start(){
   if(started||closed)throw Error('research graph starts once');
   started=true;
   try{
    const url=new URL('./cycle-preview-worklet.mjs',import.meta.url);
    await Promise.all([context.audioWorklet.addModule(url.href),context.resume()]);
    if(closed)return false;
    node=new AudioWorkletNode(context,'jwoo-cycle-research',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{prepared}});
    node.onprocessorerror=()=>fail('research audio process failed');
    node.port.onmessage=({data:m})=>{
     if(m?.type==='clock'&&Number.isInteger(m.samples))onClock(m.samples/RATE);
     if(m?.type==='done'){if(m.samples!==wav.frames||m.missing)fail('research audio did not reach its full voiced coverage');else onDone();}
     if(m?.type==='reject')fail('research controls rejected');
    };
    node.connect(context.destination);send();node.port.postMessage({type:'start'});return true;
   }catch(e){fail(e);return false;}
  },close
 };
}
