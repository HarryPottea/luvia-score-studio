// Research audio renderer. The producer cannot silently skip or replace a
// queued sample span. Telemetry/capture are for the fixture, not for release.
class PcmPreview extends AudioWorkletProcessor {
  constructor({processorOptions:{epoch,captureFrames}}) {
    super();
    this.epoch=epoch;this.ring=new Float32Array(8192);
    this.capture=new Float32Array(captureFrames);
    this.read=0;this.write=0;this.elapsed=0;this.underruns=0;this.active=false;this.failed=false;
    this.port.onmessage=({data:m})=>{
      if(m.epoch!==this.epoch)return;
      if(m.type==='start'){this.active=true;return;}
      if(m.type!=='pcm')return;
      const pcm=m.pcm;
      if(!(pcm instanceof Float32Array)||m.start!==this.write||pcm.length>1024||
          this.write-this.read+pcm.length>this.ring.length){
        this.failed=true;this.port.postMessage({type:'error',reason:'noncontiguous or over-capacity PCM'});return;
      }
      for(let i=0;i<pcm.length;++i)this.ring[(this.write+i)%this.ring.length]=pcm[i];
      this.write+=pcm.length;
    };
  }
  process(_input,outputs) {
    const channel=outputs[0]?.[0];
    if(!channel||!this.active)return !this.failed;
    for(let i=0;i<channel.length;++i) {
      if(this.read<this.write)channel[i]=this.ring[this.read++%this.ring.length];
      else{channel[i]=0;this.underruns++;}
      if(this.elapsed<this.capture.length)this.capture[this.elapsed++]=channel[i];
    }
    if(this.elapsed>=this.capture.length){
      this.port.postMessage({type:'done',pcm:this.capture,underruns:this.underruns,read:this.read},[this.capture.buffer]);return false;
    }
    this.port.postMessage({type:'clock',read:this.read,queued:this.write-this.read,t:currentTime});
    return !this.failed;
  }
}
registerProcessor('jwoo-pcm-preview',PcmPreview);
