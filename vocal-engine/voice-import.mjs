// Local-only installer; cannot be triggered by a remote HTTP request.
import {readFile,writeFile,rename,rm,stat,mkdtemp,open} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {homedir,platform,tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const windows=platform()==='win32';
const beta=process.env.JWOO_BETA_PACKAGE;
if(beta&&(!windows||!path.isAbsolute(beta)||!process.env.LOCALAPPDATA))throw Error('Invalid Beta package');
const root=beta?path.join(process.env.LOCALAPPDATA,'J-WOO Vocal Beta'):windows?path.join(process.env.LOCALAPPDATA||'', 'J-WOO Vocal Engine'):path.join(homedir(),'Library/Application Support/J-WOO Vocal Engine');
const final=path.join(root,'v1'),data=path.join(final,'Data'),configPath=path.join(final,'models.local.json');
const [file,gender,credit,terms,consent,vocoderConsent]=process.argv.slice(2);
if(vocoderConsent&&vocoderConsent!=='I_ACCEPT_OPENVPI_VOCODER_TERMS')throw Error('Invalid vocoder consent');
if(consent!=='I_HAVE_RIGHTS'||!['남성','여성'].includes(gender)||!file?.toLowerCase().endsWith('.zip')||!credit?.trim()||credit.length>150||!/^https:\/\/[^ ]+$/.test(terms||''))throw Error('공식 ZIP, 성별, 크레딧, 이용약관 URL 및 사용권 확인이 필요합니다.');
const lockPath=configPath+'.import.lock';
const lock=await open(lockPath,'wx',0o600);
try {
const config=JSON.parse(await readFile(configPath,'utf8'));
if(!Array.isArray(config.voices))throw Error('Invalid voice registry');
const renderer=path.join(beta||final,'engine',windows?'JwooRender.exe':'JwooRender'),env={...process.env,JWOO_ENGINE_DATA:data};
const list=()=>JSON.parse(execFileSync(renderer,['list'],{env,timeout:120000,encoding:'utf8',maxBuffer:1024*1024}));
const before=new Set(list().map(v=>v.id));
const st=await stat(file);if(!st.isFile()||st.size>2*1024**3)throw Error('ZIP 최대 2GB');
const h=createHash('sha256');for await(const c of createReadStream(file))h.update(c);const hash=h.digest('hex');
const bank=path.join(data,'Singers','bank-'+hash);
// Never overwrite a voicebank or treat an existing archive as a new voice.
try{await stat(bank);throw Error('이미 설치되었거나 검토가 필요한 모델입니다.');}catch(e){if(e.code!=='ENOENT')throw e;}
const testDir=await mkdtemp(path.join(tmpdir(),'jwoo-voice-probe-'));
let installed=false,registered=false,tempWritten=false;
const temp=configPath+'.new';
try{
 if(vocoderConsent==='I_ACCEPT_OPENVPI_VOCODER_TERMS'){
  const packageId='pc_nsf_hifigan_44.1k_hop512_128bin_2025.02',expected='ba7d43142d41f6900c8264b5662ca7125a50feb8760bb8b9615c61a8f5e6902e',size=52760610;
  const dir=path.join(data,'Dependencies',packageId);
  let existing=false;
  try{await stat(dir);existing=true;}catch(e){if(e.code!=='ENOENT')throw e;}
  if(existing){
   const marker=JSON.parse(await readFile(path.join(dir,'J-WOO-source.json'),'utf8'));
   if(marker.sha256!==expected)throw Error('기존 Vocoder는 변경하지 않습니다. 출처를 확인하세요.');
  }else{
   const archive=path.join(testDir,'official-vocoder.oudep');
   const r=await fetch('https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.oudep',{redirect:'follow',signal:AbortSignal.timeout(300000)});
   if(!r.ok||!r.body||!['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(new URL(r.url).hostname))throw Error('공식 Vocoder 다운로드 실패');
   let count=0;const digest=createHash('sha256');
   await pipeline(Readable.fromWeb(r.body),new Transform({transform(c,_,cb){count+=c.length;if(count>size)return cb(Error('Vocoder size'));digest.update(c);cb(null,c);}}),createWriteStream(archive,{flags:'wx',mode:0o600}));
   if(count!==size||digest.digest('hex')!==expected)throw Error('Vocoder SHA-256 불일치');
   execFileSync(renderer,['install-vocoder',archive],{env,timeout:120000,stdio:'inherit'});
  }
  console.log('OpenVPI Vocoder · CC BY-NC-SA 4.0 · https://openvpi.github.io/vocoders/');
 }
 execFileSync(renderer,['install-voice',file,hash],{env,timeout:240000,stdio:'inherit'});installed=true;
 const added=list().filter(v=>!before.has(v.id));
 if(added.length!==1)throw Error('단일 DiffSinger 보컬만 등록할 수 있습니다.');
 const m=added[0];
 if(config.voices.some(v=>v.id===m.id))throw Error('중복 보컬 ID');
 // Render an original Korean phrase before exposing this model in the UI.
 const packageRoot=beta||final;
 const {buildUstx,validatePlan,secondsAt,STYLES}=await import(pathToFileURL(path.join(packageRoot,'src','vocal-core.js')).href);
 const {validateRenderedWav}=await import(pathToFileURL(path.join(packageRoot,'vocal-engine','wav-gate.mjs')).href);
 const tone=gender==='남성'?48:60;
 const plan=validatePlan({duration:1920,tempos:[{position:0,bpm:120}],notes:[{position:480,duration:480,tone,lyric:'빛'},{position:960,duration:480,tone:tone+2,lyric:'이'},{position:1440,duration:480,tone:tone+4,lyric:'나'}]});
 // Try only the two built-in Korean phonemizers, on separate clean caches.
 // A model is not registered until a real probe returns validated audio.
 let phonemizer=null,probeSha256=null;
 const failed=[];
 for(const candidate of ['korean-legacy','korean-g2p']){
  const input=path.join(testDir,candidate+'.ustx'),output=path.join(testDir,candidate+'.wav');
  try{
   await writeFile(input,buildUstx(plan,{id:m.id,expressions:[],phonemizer:candidate},STYLES.neutral),{flag:'wx',mode:0o600});
   execFileSync(renderer,['render',input,output],{env:{...env,JWOO_ENGINE_CACHE:path.join(testDir,candidate+'-cache')},timeout:550000,stdio:'inherit'});
   if((await stat(output)).size>160*1024*1024)throw Error('시험 WAV 크기 초과');
   const wav=validateRenderedWav(await readFile(output),secondsAt(plan,1920),secondsAt(plan,1920));
   probeSha256=createHash('sha256').update(wav).digest('hex');
   phonemizer=candidate;break;
  }catch(error){failed.push(candidate);console.error('한국어 보컬 호환성 시험 실패: '+candidate);}
 }
 if(!phonemizer)throw Error('한국어 음소 변환기 실제 가창 시험 실패: '+failed.join(', '));
 // No unsupported expression advertising. Verified native/model expression capabilities required separately.
 config.voices.push({id:m.id,label:m.name,gender,credit:credit.trim(),termsUrl:terms,korean:true,usageAccepted:true,phonemizer,expressions:[],archiveSha256:hash,source:'USER_LICENSED_LOCAL',renderProbe:{status:'WAV_GATE_PASS',sha256:probeSha256,pronunciation:'NOT_VERIFIED',gender:'USER_DECLARED',timestamp:new Date().toISOString()}});
 await writeFile(temp,JSON.stringify(config,null,2),{flag:'wx',mode:0o600});tempWritten=true;
 await rename(temp,configPath);registered=true;tempWritten=false;
 console.log('보컬 등록 완료: '+m.name+' ('+gender+'). 브라우저에서 엔진 재연결을 선택하세요.');
}catch(e){
 if(tempWritten)await rm(temp,{force:true});
 if(installed&&!registered)await rm(bank,{recursive:true,force:true});
 console.error('모델 등록 실패: '+e.message+' — 기존 등록 보컬은 변경하지 않습니다.');throw e;
}finally{await rm(testDir,{recursive:true,force:true});}
}finally{await lock.close();await rm(lockPath,{force:true});}
