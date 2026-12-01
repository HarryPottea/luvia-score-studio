// Explicitly authorized local acceptance: real engine, real installed voicebanks.
// No network beyond loopback, no downloads, no configuration changes.
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateRenderedWav} from './wav-gate.mjs';
import {secondsAt,validatePlan,STYLES} from '../src/vocal-core.js';
const [out,maleId,femaleId,consent]=process.argv.slice(2);
const key=process.env.JWOO_VOCAL_KEY,origin=process.env.JWOO_ORIGIN;
if(!out||!maleId||!femaleId||maleId===femaleId||consent!=='--authorized-real-render'||!key||key.length<24||!origin)throw Error('Usage: node vocal-engine/acceptance.mjs NEW_OUTPUT_DIR MALE_ID FEMALE_ID --authorized-real-render (set local key and origin; approved models only)');
const port=process.env.JWOO_PORT||'19470';if(!['19470','19473'].includes(port))throw Error('Unsupported local port');
const host='http://127.0.0.1:'+port;
const request=async(route,options={})=>{
 const r=await fetch(host+route,{...options,redirect:'error',headers:{Origin:origin,Authorization:'Bearer '+key,...options.headers},signal:AbortSignal.timeout(route==='/render'?600000:135000)});
 if(!r.ok)throw Error(route+' failed ('+r.status+')');
 return r;
};
const voices=(await (await request('/voices')).json()).voices;
const targets=[['male',maleId,'남성',48],['female',femaleId,'여성',60]];
for(const [,id,gender] of targets)if(!voices.some(v=>v.id===id&&v.gender===gender))throw Error('Approved distinct model not discovered: '+gender);
await mkdir(out,{recursive:false,mode:0o700});
const records=[];
for(const [file,id,gender,tone] of targets){
 const plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120},{position:1920,bpm:90}],notes:[{position:480,duration:480,tone,lyric:'빛'},{position:960,duration:480,tone:tone+2,lyric:'이'},{position:1920,duration:480,tone:tone+4,lyric:'온'},{position:2400,duration:480,tone:tone+2,lyric:'다'}]});
 const res=await request('/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan,modelId:id,style:STYLES.neutral})});
 if(!res.headers.get('content-type')?.startsWith('audio/wav'))throw Error('Non-WAV response');
 const chunks=[];let size=0;
 for await(const c of res.body){size+=c.length;if(size>160*1024*1024)throw Error('Response too large');chunks.push(c);}
 const bytes=Buffer.concat(chunks),full=secondsAt(plan,plan.duration);
 const verified=validateRenderedWav(bytes,secondsAt(plan,2880),full);
 await writeFile(out+'/'+file+'.wav',verified,{flag:'wx',mode:0o600});
 records.push({gender,modelId:id,file:file+'.wav',sha256:createHash('sha256').update(verified).digest('hex'),expectedDurationSeconds:full,expectedFirstNoteSeconds:secondsAt(plan,480),status:'WAV_GATE_PASS',listening:'NOT_VERIFIED',logicAlignment:'NOT_VERIFIED'});
}
await writeFile(out+'/result.json',JSON.stringify({status:'REAL_WAV_RETURNED_AUDITION_REQUIRED',records},null,2),{flag:'wx',mode:0o600});
console.log('Both WAV files returned. Listening and Logic alignment remain required.');
