// CI-only real rendering against the explicitly licensed Chiaki official release.
// No model binaries or raw weights are uploaded or included in a package.
import {mkdir,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import path from 'node:path';
import {buildUstx,validatePlan,secondsAt,STYLES} from '../src/vocal-core.js';
import {validateRenderedWav} from './wav-gate.mjs';
const [renderer,work,flag]=process.argv.slice(2);
if(flag!=='--ci-licensed-chiaki-render'||!path.isAbsolute(renderer||'')||!path.isAbsolute(work||''))throw Error('Explicit isolated CI render only');
const run=promisify(execFile),hash='20bdc0c4a70580be3697013be54ad895c2e115cc8dea0e924d441d2fa97a8424',size=451333586;
await mkdir(work,{mode:0o700});
const archive=path.join(work,'Chiaki.zip'),data=path.join(work,'Data'),input=path.join(work,'fixture.ustx'),output=path.join(work,'fixture.wav');
try{
 const r=await fetch('https://github.com/chiakich/OpenUtau-chiaki/releases/download/voicebank-v7/Chiaki.zip',{redirect:'follow',signal:AbortSignal.timeout(600000)});
 if(!r.ok||!r.body||!['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(new URL(r.url).hostname))throw Error('Official voice download failed');
 const h=createHash('sha256');let n=0;
 await pipeline(Readable.fromWeb(r.body),new Transform({transform(c,_,cb){n+=c.length;if(n>size)return cb(Error('Size limit'));h.update(c);cb(null,c);}}),createWriteStream(archive,{flags:'wx',mode:0o600}));
 if(n!==size||h.digest('hex')!==hash)throw Error('Model checksum mismatch');
 const opts={env:{...process.env,JWOO_ENGINE_DATA:data},timeout:240000,maxBuffer:1024*1024};
 await run(renderer,['install-chiaki',archive],opts);
 const voices=JSON.parse((await run(renderer,['list'],opts)).stdout);
 const m=voices.find(v=>v.singerType==='DiffSinger'&&/chiaki/i.test(v.name));if(!m)throw Error('Actual model discovery failed');
 const plan=validatePlan({duration:3840,tempos:[{position:0,bpm:120},{position:1920,bpm:90}],notes:[{position:480,duration:480,tone:60,lyric:'빛'},{position:960,duration:480,tone:62,lyric:'이'},{position:1920,duration:480,tone:64,lyric:'온'},{position:2400,duration:480,tone:62,lyric:'다'}]});
 await writeFile(input,buildUstx(plan,{id:m.id,expressions:[]},STYLES.neutral),{flag:'wx',mode:0o600});
 await run(renderer,['render',input,output],{...opts,timeout:550000});
 if((await stat(output)).size>160*1024*1024)throw Error('WAV size limit');
 const raw=await readFile(output),wav=validateRenderedWav(raw,secondsAt(plan,2880),secondsAt(plan,3840));
 console.log(JSON.stringify({status:'PASS_REAL_FEMALE_WAV_GATE',credit:'Vocal: Chiaki',modelArchiveSha256:hash,modelId:m.id,wavSha256:createHash('sha256').update(wav).digest('hex'),bytes:wav.length,expectedSeconds:secondsAt(plan,3840),audition:'NOT_VERIFIED',logic:'NOT_VERIFIED'}));
}finally{await rm(work,{recursive:true,force:true});}
