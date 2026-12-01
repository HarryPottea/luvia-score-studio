import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRenderedWav} from '../vocal-engine/wav-gate.mjs';
function fixture({format=1,bits=16,seconds=1,silent=false}={}){
  const rate=8000,align=bits/8,len=seconds*rate*align,pad=len%2,b=new Uint8Array(44+len+pad),d=new DataView(b.buffer);
  const put=(i,s)=>{for(let j=0;j<s.length;j++)b[i+j]=s.charCodeAt(j);};
  put(0,'RIFF');d.setUint32(4,b.length-8,true);put(8,'WAVE');put(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,format,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*align,true);d.setUint16(32,align,true);d.setUint16(34,bits,true);put(36,'data');d.setUint32(40,len,true);
  if(format===1&&bits===8)b.fill(128,44,44+len);
  if(!silent){if(format===3)d.setFloat32(44,0.2,true);else if(bits===8)b[44]=160;else d.setInt16(44,1000,true);}
  return b;
}
function cases(check,ok,bad){
  check('PCM16 valid',()=>ok(validateRenderedWav(fixture(),1,1).length===16044));
  check('PCM8 silence rejected',()=>bad(()=>validateRenderedWav(fixture({bits:8,silent:true}),1,1),'Silent'));
  check('PCM16 silence rejected',()=>bad(()=>validateRenderedWav(fixture({silent:true}),1,1),'Silent'));
  check('float negative zero silent',()=>{const b=fixture({format:3,bits:32,silent:true});new DataView(b.buffer).setFloat32(44,-0,true);bad(()=>validateRenderedWav(b,1,1),'Silent');});
  check('float NaN rejected even after audible sample',()=>{const b=fixture({format:3,bits:32});new DataView(b.buffer).setFloat32(48,NaN,true);bad(()=>validateRenderedWav(b,1,1),'Non-finite');});
  check('invalid RIFF size',()=>{const b=fixture();new DataView(b.buffer).setUint32(4,4,true);bad(()=>validateRenderedWav(b,1,1),'RIFF');});
  check('invalid alignment',()=>{const b=fixture();new DataView(b.buffer).setUint16(32,1,true);bad(()=>validateRenderedWav(b,1,1),'format');});
  check('unsupported codec',()=>{const b=fixture();new DataView(b.buffer).setUint16(20,6,true);bad(()=>validateRenderedWav(b,1,1),'format');});
  check('truncated chunk',()=>{const b=fixture();new DataView(b.buffer).setUint32(40,999999,true);bad(()=>validateRenderedWav(b,1,1),'Truncated');});
  check('short render rejected',()=>bad(()=>validateRenderedWav(fixture({seconds:0.25}),1,1),'duration'));
  check('overlong render rejected',()=>bad(()=>validateRenderedWav(fixture({seconds:12}),1,1),'duration'));
  check('PCM8 silence padding preserves source samples',()=>{const b=fixture({bits:8}),out=validateRenderedWav(b,1,2);ok(out.length===16044&&out[44]===160&&out[8044]===128&&out[16043]===128);});
  check('PCM16 trailing silence preserves original data',()=>{const b=fixture(),out=validateRenderedWav(b,1,2);ok(out.length===32044&&out[44]===b[44]&&out[45]===b[45]&&out[16044]===0);});
  check('valid float audio accepted',()=>ok(validateRenderedWav(fixture({format:3,bits:32}),1,1).length===32044));
  check('invalid timeline rejected',()=>bad(()=>validateRenderedWav(fixture(),2,1),'timeline'));
}
cases((name,fn)=>test(name,fn),v=>assert.ok(v),(fn,msg)=>assert.throws(fn,e=>e.message.includes(msg)));
