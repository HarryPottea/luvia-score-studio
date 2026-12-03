// CI-only real rendering against the explicitly licensed Chiaki official release.
// No model binaries or raw weights are uploaded or included in a package.
import {mkdir,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import path from 'node:path';
import {buildUstx,validatePlan,secondsAt,STYLES} from '../src/vocal-core.js';
import {validateRenderedWav} from './wav-gate.mjs';
import {verifyActualExpression} from './real-expression-smoke.mjs';
import {alignedVocal,readPcmWav,tempoMidi,timelineFor} from '../src/vocal-workflow.js';
const [renderer,work,flag]=process.argv.slice(2);
if(flag!=='--ci-licensed-chiaki-render'||!path.isAbsolute(renderer||'')||!path.isAbsolute(work||''))throw Error('Explicit isolated CI render only');
let bridge=null;
const run=promisify(execFile),hash='20bdc0c4a70580be3697013be54ad895c2e115cc8dea0e924d441d2fa97a8424',size=451333586;
await mkdir(work,{mode:0o700});
const archive=path.join(work,'Chiaki.zip'),data=path.join(work,'Data'),input=path.join(work,'fixture.ustx'),output=path.join(work,'fixture.wav');
try{
 const r=await fetch('https://github.com/chiakich/OpenUtau-chiaki/releases/download/voicebank-v7/Chiaki.zip',{redirect:'follow',signal:AbortSignal.timeout(600000)});
 if(!r.ok||!r.body||!['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(new URL(r.url).hostname))throw Error('Official voice download failed');
 const h=createHash('sha256');let n=0;
 await pipeline(Readable.fromWeb(r.body),new Transform({transform(c,_,cb){n+=c.length;if(n>size)return cb(Error('Size limit'));h.update(c);cb(null,c);}}),createWriteStream(archive,{flags:'wx',mode:0o600}));
 if(n!==size||h.digest('hex')!==hash)throw Error('Model checksum mismatch');
 const opts={env:{...process.env,JWOO_ENGINE_DATA:data,JWOO_ENGINE_CACHE:path.join(work,'initial-cache')},timeout:240000,maxBuffer:1024*1024};
 await run(renderer,['install-chiaki',archive],opts);
 const voices=JSON.parse((await run(renderer,['list'],opts)).stdout);
 const m=voices.find(v=>v.singerType==='DiffSinger'&&/chiaki/i.test(v.name));if(!m)throw Error('Actual model discovery failed');
 const plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120},{position:1920,bpm:90}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1920,duration:480,tone:64,lyric:'온'},{position:2400,duration:480,tone:62,lyric:'다'}]});
 // The requested range begins after an earlier bar at 100 BPM.
 plan.startMeasure=2;plan.measures=[{start:0,end:1920},{start:1920,end:3840}];
 plan.timeline={startTick:1920,endTick:5760,totalTicks:7680,tempos:[{position:0,bpm:100},{position:1920,bpm:120},{position:3840,bpm:90}]};
 await writeFile(input,buildUstx(plan,{id:m.id,expressions:[]},STYLES.neutral),{flag:'wx',mode:0o600});
 await run(renderer,['render',input,output],{...opts,timeout:550000});
 if((await stat(output)).size>160*1024*1024)throw Error('WAV size limit');
 const raw=await readFile(output),wav=validateRenderedWav(raw,secondsAt(plan,2880),secondsAt(plan,3840));
 const registry=path.join(work,'models.local.json');
 await writeFile(registry,JSON.stringify({voices:[{id:m.id,label:m.name,gender:'여성',credit:'Chiaki',termsUrl:'https://chiaki.ch/en/character/chiaki',korean:true,usageAccepted:true,expressions:[]}]}),{flag:'wx',mode:0o600});
 const origin='http://127.0.0.1:5173',key=randomBytes(32).toString('hex'),host='http://127.0.0.1:19470';
 bridge=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{...opts.env,JWOO_PORT:'19470',JWOO_ORIGIN:origin,JWOO_VOCAL_KEY:key,JWOO_MODELS:registry,JWOO_RENDERER:renderer,JWOO_PAIRING:'0'},stdio:['ignore','pipe','pipe']});
 bridge.stdout.resume();
 // Test-only child diagnostics: record a bounded generic failure category, not keys or paths.
 let engineError='';bridge.stderr.on('data',chunk=>{if(engineError.length<2000)engineError+=String(chunk).slice(0,2000-engineError.length);});
 let ready=false;
 for(let i=0;i<40;i++){if(bridge.exitCode!==null)throw Error('Bridge exited');try{const res=await fetch(host+'/health',{headers:{Origin:origin},signal:AbortSignal.timeout(1000)});if(res.ok&&(await res.json()).engine==='jwoo-vocal'){ready=true;break;}}catch{}await sleep(250);}
 if(!ready)throw Error('Bridge unavailable');
 const headers={Origin:origin,Authorization:'Bearer '+key};
 if((await fetch(host+'/voices',{headers:{Origin:origin}})).status!==401)throw Error('Authentication gate failed');
 if((await fetch(host+'/voices',{headers:{...headers,Origin:'https://untrusted.invalid'}})).status!==403)throw Error('Origin gate failed');
 const discovered=await fetch(host+'/voices',{headers,signal:AbortSignal.timeout(135000)});
 if(!discovered.ok)throw Error('Authenticated model discovery failed');
 const actualModel=(await discovered.json()).voices.find(v=>v.id===m.id);if(!actualModel)throw Error('Authenticated model discovery failed');
 await verifyActualExpression({renderer,work,opts,run,model:actualModel,host,headers});
 for(const attempt of ['FIRST_BRIDGE','WARM_BRIDGE']){
 const response=await fetch(host+'/render',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({plan,modelId:m.id,style:STYLES.neutral}),signal:AbortSignal.timeout(600000)});
 if(!response.ok||!response.headers.get('content-type')?.startsWith('audio/wav')){
  const category=/NATIVE_RENDER_FAILURE|Native renderer process failed/i.test(engineError)?'NATIVE_PROCESS':/Korean phoneme|phrase validation/i.test(engineError)?'PHONEME_VALIDATION':/timeout|timed out/i.test(engineError)?'TIMEOUT':/WAV|RIFF|audio duration/i.test(engineError)?'WAV_GATE':'UNKNOWN';
 const nativeLine=engineError.split(/\r?\n/).find(x=>x.startsWith('NATIVE_RENDER_FAILURE '));
 if(nativeLine)console.log(nativeLine.replaceAll(work,'<test-profile>').slice(0,1500));
  const exact=['Invalid WAV length','Invalid timeline','Invalid RIFF size or signature','Truncated WAV chunk','Invalid or duplicate fmt chunk','Duplicate data chunk','Missing WAV data','Unsupported WAV sample format','Non-finite WAV sample','Silent WAV','Unexpected audio duration','Audio too large','Invalid output length','Native phrase returned invalid or silent PCM.','No phrases ready.'].find(x=>engineError.includes(x))||'UNCLASSIFIED';
  throw Error('Actual bridge render failed: '+response.status+' category='+category+' reason='+exact);
 }
 const chunks=[];let received=0;for await(const chunk of response.body){received+=chunk.length;if(received>160*1024*1024)throw Error('WAV exceeds limit');chunks.push(chunk);}
 const returned=validateRenderedWav(Buffer.concat(chunks),secondsAt(plan,2880),secondsAt(plan,3840));
 const t=timelineFor(plan),aligned=alignedVocal(returned,plan),original=readPcmWav(returned),stem=readPcmWav(aligned.wav);
 if(t.offsetSeconds!==2.4||aligned.offsetFrames!==Math.round(2.4*original.rate)||stem.frames!==Math.max(Math.round(t.totalSeconds*original.rate),aligned.offsetFrames+original.frames))throw Error('Stage 2 alignment frame count');
 for(let f=0;f<aligned.offsetFrames;f++)for(let c=0;c<stem.channels;c++)if(stem.sample(f,c)!==0)throw Error('Stage 2 leading silence mismatch');
 for(let f=0;f<original.frames;f++)for(let c=0;c<stem.channels;c++)if(Math.abs(stem.sample(f+aligned.offsetFrames,c)-original.sample(f,c))>1/32768)throw Error('Stage 2 shifted PCM mismatch');
 const midi=tempoMidi(plan);if(String.fromCharCode(...midi.slice(0,4))!=='MThd')throw Error('Stage 2 MIDI header');
 if(attempt==='FIRST_BRIDGE'&&process.env.JWOO_ENSEMBLE_TEST_DIR){
  const out=process.env.JWOO_ENSEMBLE_TEST_DIR;if(!path.isAbsolute(out)||path.dirname(work)!==path.dirname(out))throw Error('Invalid disposable ensemble output');
  await writeFile(path.join(out,'female.wav'),returned,{flag:'wx',mode:0o600});
  await writeFile(path.join(out,'female.json'),JSON.stringify({plan,model:{id:m.id,credit:'Chiaki',termsUrl:'https://chiaki.ch/en/character/chiaki'},style:STYLES.neutral}),{flag:'wx',mode:0o600});
 }
 console.log(JSON.stringify({status:'PASS_STAGE2_REAL_ALIGNED_GUIDE',model:m.name,attempt,offsetSeconds:t.offsetSeconds,offsetFrames:aligned.offsetFrames,frames:stem.frames,sampleRate:stem.rate,midiBytes:midi.length,logic:'NOT_VERIFIED'}));
 console.log(JSON.stringify({status:'PASS_REAL_FEMALE_BRIDGE_RENDER',attempt,credit:'Vocal: Chiaki',modelId:m.id,bytes:returned.length,wavSha256:createHash('sha256').update(returned).digest('hex'),audition:'NOT_VERIFIED',logic:'NOT_VERIFIED'}));
 }
 console.log(JSON.stringify({status:'PASS_REAL_FEMALE_WAV_GATE',credit:'Vocal: Chiaki',modelArchiveSha256:hash,modelId:m.id,wavSha256:createHash('sha256').update(wav).digest('hex'),bytes:wav.length,expectedSeconds:secondsAt(plan,3840),audition:'NOT_VERIFIED',logic:'NOT_VERIFIED'}));
}finally{if(bridge&&bridge.exitCode===null){const exited=once(bridge,'exit');bridge.kill('SIGTERM');await exited;}await rm(work,{recursive:true,force:true});}
