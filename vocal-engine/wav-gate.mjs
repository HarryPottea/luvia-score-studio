// Validate actual PCM/IEEE float samples; no external dependencies.
export function validateRenderedWav(bytes, expectedSeconds, fullSeconds) {
  const limit=160*1024*1024;
  const fail=m=>{throw new Error(m);};
  if(!(bytes instanceof Uint8Array)||bytes.length<44||bytes.length>limit)fail('Invalid WAV length');
  if(!Number.isFinite(expectedSeconds)||!Number.isFinite(fullSeconds)||expectedSeconds<=0||fullSeconds<expectedSeconds||fullSeconds>600)fail('Invalid timeline');
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  const tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(tag(0)!=='RIFF'||tag(8)!=='WAVE'||u32(4)!==bytes.length-8)fail('Invalid RIFF size or signature');
  let fmt=null,data=null;
  for(let i=12;i<bytes.length;){
    if(i+8>bytes.length)fail('Truncated WAV chunk');
    const id=tag(i),len=u32(i+4),start=i+8,next=start+len+(len%2);
    if(next>bytes.length)fail('Truncated WAV chunk');
    if(id==='fmt '){
      if(fmt||len<16)fail('Invalid or duplicate fmt chunk');
      fmt={format:u16(start),channels:u16(start+2),rate:u32(start+4),byteRate:u32(start+8),align:u16(start+12),bits:u16(start+14)};
    }
    if(id==='data'){if(data)fail('Duplicate data chunk');data={start,len};}
    i=next;
  }
  if(!fmt||!data||!data.len)fail('Missing WAV data');
  const {format,channels,rate,byteRate,align,bits}=fmt;
  if(![1,3].includes(format)||!(format===1?[8,16,24,32]:[32,64]).includes(bits)||channels<1||channels>2||rate<8000||rate>192000||align!==channels*bits/8||byteRate!==rate*align||data.len%align)fail('Unsupported WAV sample format');
  let audible=false;
  const width=bits/8;
  for(let i=data.start;i<data.start+data.len;i+=width){
    let sample;
    if(format===3){
      sample=bits===32?d.getFloat32(i,true):d.getFloat64(i,true);
      if(!Number.isFinite(sample))fail('Non-finite WAV sample');
    }else if(bits===8)sample=(bytes[i]-128)/128;
    else if(bits===16)sample=d.getInt16(i,true)/32768;
    else if(bits===24){const v=bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16;sample=(v&0x800000?v-0x1000000:v)/8388608;}
    else sample=d.getInt32(i,true)/2147483648;
    if(Math.abs(sample)>0.00001)audible=true;
  }
  if(!audible)fail('Silent WAV');
  const duration=data.len/align/rate;
  // A coarse duration gate, not an onset/pitch/pronunciation check.
  if(duration<expectedSeconds-0.5||duration>fullSeconds+10)fail('Unexpected audio duration');
  const frames=Math.max(data.len/align,Math.ceil(fullSeconds*rate));
  if(frames===data.len/align)return bytes;
  const len=frames*align,pad=len%2;
  if(44+len+pad>limit)fail('Audio too large');
  const out=new Uint8Array(44+len+pad),o=new DataView(out.buffer);
  const put=(i,s)=>{for(let j=0;j<s.length;j++)out[i+j]=s.charCodeAt(j);};
  put(0,'RIFF');o.setUint32(4,out.length-8,true);put(8,'WAVE');put(12,'fmt ');o.setUint32(16,16,true);
  o.setUint16(20,format,true);o.setUint16(22,channels,true);o.setUint32(24,rate,true);o.setUint32(28,byteRate,true);o.setUint16(32,align,true);o.setUint16(34,bits,true);
  put(36,'data');o.setUint32(40,len,true);
  if(format===1&&bits===8)out.fill(128,44,44+len);
  out.set(bytes.subarray(data.start,data.start+data.len),44);
  return out;
}
