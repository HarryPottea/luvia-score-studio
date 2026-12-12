import test from 'node:test';
import assert from 'node:assert/strict';
import {encodePcm16,readPcmWav} from '../src/vocal-workflow.js';
import {prepareMonitorPcm,monitorFrameCount} from '../src/vocal-monitor-source.js';

function wave(rate,signal,samples=rate){return readPcmWav(encodePcm16({rate,channels:1,frames:samples,sample:signal}));}
const rms=(x,a=100,b=x.length-100)=>Math.sqrt(x.subarray(a,b).reduce((s,v)=>s+v*v,0)/(b-a));
test('48k preview is exactly source PCM and conversion bounds are enforced',()=>{
 const wav=wave(48000,i=>.4*Math.sin(i*.071),24001),out=prepareMonitorPcm(wav);
 assert.equal(out.length,24001);assert.ok(out.every((v,i)=>v===wav.sample(i)));
 assert.throws(()=>monitorFrameCount({...wav,channels:2}),/Unsupported/);
 assert.equal(monitorFrameCount({...wav,frames:1440000}),1440000);
 assert.throws(()=>monitorFrameCount({...wav,frames:1440001}),/Unsupported/);
});
test('44.1k monitor maps the original timeline once and carries audible frequency',()=>{
 const rate=44100,f=437,w=wave(rate,i=>.3*Math.sin(2*Math.PI*f*i/rate),rate+3);
 const out=prepareMonitorPcm(w),before=prepareMonitorPcm(w);
 assert.equal(out.length,Math.ceil(w.frames*48000/w.rate));
 assert.deepEqual(out,before);
 assert.ok(Math.abs(rms(out)-.3/Math.SQRT2)<.002);
 const crossings=[];
 for(let i=200;i<out.length-200;i++)if(out[i-1]<0&&out[i]>=0)
  crossings.push(i-1-out[i-1]/(out[i]-out[i-1]));
 const hz=48000*(crossings.length-1)/(crossings.at(-1)-crossings[0]);
 assert.ok(Math.abs(hz-f)<.03,hz);
});
test('96k monitor attenuates a tone above the destination Nyquist frequency',()=>{
 const rate=96000,out=prepareMonitorPcm(wave(rate,i=>.3*Math.sin(2*Math.PI*35000*i/rate)));
 assert.ok(rms(out)<.004,rms(out));
});
test('long preview stays within a short grid-aligned source region and can reach the last sample',async()=>{
 const {monitorPreviewWindow}=await import('../src/vocal-monitor-source.js');
 for(const rate of [16000,44100,48000,96000]){
  const wav={rate,channels:1,format:1,bits:16,frames:rate*60+1};
  for(const seconds of [0,1.551,27.501,60+1/rate,610]){
   const {first,last,partial}=monitorPreviewWindow(wav,seconds);
   assert.ok(partial&&first>=0&&last<=wav.frames&&last-first<=12*rate);
   assert.equal(first%(rate/100),0);
   const frame=Math.min(wav.frames-1,Math.floor(seconds*rate));
   assert.ok(frame>=first&&frame<last,[frame,first,last]);
   if(frame===wav.frames-1)assert.equal(last,wav.frames);
  }
  assert.deepEqual(monitorPreviewWindow({...wav,frames:30*rate},14),{first:0,last:30*rate,partial:false});
  assert.throws(()=>monitorPreviewWindow(wav,NaN),/cursor/);
  assert.throws(()=>monitorPreviewWindow({...wav,frames:rate*611}),/Unsupported/);
 }
});

test('a long-source selected monitor range stays on the analysis grid without a full song copy',async()=>{
 const {monitorPreviewWindow}=await import('../src/vocal-monitor-source.js');
 const rate=48000,wav={rate,channels:1,format:1,bits:16,frames:60*rate,seconds:60};
 const r=monitorPreviewWindow(wav,20.123,{start:20.123,end:24.567,loop:true});
 assert.ok(r.partial&&r.first<=20.123*rate&&r.last>=24.567*rate);
 assert.equal(r.first%(rate/100),0);assert.ok(r.last-r.first<5*rate);
 const tail=monitorPreviewWindow(wav,59.9,{start:59.9,end:60,loop:false});
 assert.ok(tail.last-tail.first>=rate/2&&tail.last===wav.frames);
 assert.throws(()=>monitorPreviewWindow(wav,20,{start:20,end:51,loop:true}),/구간/);
});
