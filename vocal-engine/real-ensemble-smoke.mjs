// Isolated CI only: combine two actual authenticated native model returns.
import {readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ensembleAudio,ensembleManifest,renderEnsemble,ClipCache} from '../src/vocal-ensemble-core.js';
import {readPcmWav} from '../src/vocal-workflow.js';
const dir=process.argv[2];
if(!dir||!path.isAbsolute(dir)||path.basename(dir)!=='ensemble-real'||process.env.JWOO_ENSEMBLE_TEST_DIR!==dir)throw Error('Disposable ensemble test only');
try{
 const inputs=[];
 for(const [i,gender] of ['female','male'].entries()){
  const meta=JSON.parse(await readFile(path.join(dir,gender+'.json'),'utf8'));
  const bytes=await readFile(path.join(dir,gender+'.wav'));
  inputs.push({...meta,id:gender,name:gender,lane:{partId:gender,voice:'1',staff:'1'},gain:.6,pan:i===0?-.25:.25,mute:false,solo:false,key:gender,bytes});
 }
 if(inputs[0].model.id===inputs[1].model.id||createHash('sha256').update(inputs[0].bytes).digest('hex')===createHash('sha256').update(inputs[1].bytes).digest('hex'))throw Error('Independent audio required');
 const cache=new ClipCache(),calls=[];
 const rows=await renderEnsemble(inputs.map(({bytes,...r})=>r),{cache,render:async r=>{calls.push(r.id);return inputs.find(x=>x.id===r.id).bytes;}});
 if(calls.join(',')!=='female,male')throw Error('Independent voice queue');
 await renderEnsemble(inputs.map(({bytes,...r})=>r),{cache,render:async()=>{throw Error('Cache failure');}});
 const result=ensembleAudio(rows,{exportStems:true}),manifest=ensembleManifest(rows,result),mix=readPcmWav(result.mix);
 if(result.offsetFrames!==105840||result.frames!==429240||result.rate!==44100||mix.channels!==2||result.stems.length!==2||result.activeIds.length!==2)throw Error('Common score origin mismatch');
 for(let i=0;i<rows.length;i++){
  const stem=readPcmWav(result.stems[i].wav),original=readPcmWav(rows[i].bytes);
  if(stem.frames!==mix.frames||stem.rate!==mix.rate||original.rate!==mix.rate)throw Error('Stem alignment failure');
  for(let f=0;f<stem.frames;f++)for(let c=0;c<stem.channels;c++){
   const expected=original.sample(f-result.offsetFrames,c);
   if(Math.abs(stem.sample(f,c)-expected)>1/32768)throw Error('Stem sample mismatch');
  }
 }
 const readPcm=rows.map(r=>readPcmWav(r.bytes));
 let audible=false;
 for(let f=0;f<mix.frames;f++)for(let c=0;c<2;c++){
  const expected=rows.reduce((sum,r,i)=>sum+readPcm[i].sample(f-result.offsetFrames,c)*r.gain*Math.SQRT2*(c===0?Math.cos((r.pan+1)*Math.PI/4):Math.sin((r.pan+1)*Math.PI/4)),0)*result.peakReduction;
  if(Math.abs(mix.sample(f,c)-expected)>1/32768+1e-6)throw Error('Actual ensemble mix sample mismatch');
  if(Math.abs(mix.sample(f,c))>0.0001)audible=true;
 }
 if(!audible||manifest.tracks.length!==2)throw Error('Missing audible ensemble');
 console.log(JSON.stringify({status:'PASS_STAGE3_REAL_DUET_STEMS',voices:manifest.tracks.map(r=>r.credit),sampleRate:result.rate,frames:result.frames,offsetFrames:result.offsetFrames,stemSha256:result.stems.map(s=>createHash('sha256').update(s.wav).digest('hex')),mixSha256:createHash('sha256').update(result.mix).digest('hex'),logic:'NOT_VERIFIED',audition:'NOT_VERIFIED',licenseScope:'TECHNICAL_COMPATIBILITY_ONLY'}));
}finally{await rm(dir,{recursive:true,force:true});}
