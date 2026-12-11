// Sample-domain clock, bounded buffer; no allocating audio blocks or capturing
// user audio here. A missed deadline ends the experimental preview visibly.
class PcmPreview extends AudioWorkletProcessor {
 constructor({processorOptions:{epoch}}){
  super();
  this.epoch=epoch;this.queue=new Float32Array(2048);
  this.read=this.write=0;this.end=-1;this.playing=this.failed=false;
  this.link=this.port;this.bound=false;this.flow=null;this.owed=false;this.urgent=false;this.reported=0;
  this.receive=({data:m})=>{
   if(m?.epoch!==epoch||this.failed)return;
   if(m.type==='attach'){
    if(this.bound||this.playing||this.write||!(m.port instanceof MessagePort)){this.fail('protocol');return;}
    if(m.flow!==null&&m.flow!==undefined){
     if(![1024,1536].includes(m.flow.target)||![256,384,512].includes(m.flow.batch)||m.flow.batch>m.flow.target/2){this.fail('protocol');return;}
     this.flow=m.flow;
    }
    this.bound=true;this.link=m.port;this.port.onmessage=null;this.link.onmessage=this.receive;return;
   }
   if(m.type==='nudge'&&this.flow){this.urgent=true;this.demand();return;}
   if(m.type==='start'){this.playing=true;this.demand();return;}
   if(m.type==='end'&&m.frames===this.write){this.end=m.frames;return;}
   if(m.type!=='pcm'||this.end>=0||!(m.pcm instanceof Float32Array)||m.pcm.length>1024||
    m.start!==this.write||m.pcm.length>this.queue.length-(this.write-this.read)){this.fail('protocol');return;}
   for(let i=0;i<m.pcm.length;i++)this.queue[(this.write+i)&2047]=m.pcm[i];
   this.write+=m.pcm.length;
   if(this.flow){this.owed=false;this.demand();}
  };
  this.port.onmessage=this.receive;
 }
 demand(){
  if(!this.flow||!this.playing||this.owed||this.end>=0||this.failed)return false;
  const credit=this.write-this.read,limit=this.flow.target-(this.urgent?128:this.flow.batch);
  if(credit>limit)return false;
  this.owed=true;this.urgent=false;this.reported=this.read;
  this.link.postMessage({type:'credit',epoch:this.epoch,read:this.read,write:this.write});
  return true;
 }
 send(type,reason){this.link.postMessage({type,epoch:this.epoch,read:this.read,...(reason?{reason}:{})});}
 fail(reason){this.failed=true;this.send('error',reason);}
 process(_inputs,outputs){
  if(this.failed)return false;
  const out=outputs[0]?.[0];
  if(!out||!this.playing)return true;
  const remaining=this.end<0?out.length:Math.min(out.length,this.end-this.read);
  if(this.write-this.read<remaining){this.fail('underrun');return false;}
  for(let i=0;i<remaining;i++)out[i]=this.queue[this.read++&2047];
  if(this.read===this.end){this.send('done');return false;}
  if(!this.flow)this.send('clock');
  else if(!this.demand()&&this.read-this.reported>=512){this.reported=this.read;this.send('clock');}
  return true;
 }
}
registerProcessor('jwoo-desktop-pcm-preview',PcmPreview);
