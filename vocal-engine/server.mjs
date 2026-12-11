// Loopback-only adapter to a separately installed OpenUtau HTTP API.
// Never serves models, local files or arbitrary proxy paths.
import http from 'node:http';
import {createAnalysisService,readAnalysisBody} from './analysis-service.mjs';
import {readTuneBody,tuneWav} from './tuning-service.mjs';
import {createTimingService} from './timing-service.mjs';
import {createLivePreviewService,LIVE_WAV_LIMIT} from './live-preview-service.mjs';
import {createWorldPreparedService,WORLD_PREPARED_WAV_LIMIT} from './world-prepared-service.mjs';
import {preparedTestVoice,preparedTestWav} from './prepared-test-voice.mjs';
import {validateRenderedWav} from './wav-gate.mjs';
import {createInstallManager,InstallError} from './install-manager.mjs';
import {createSessionStore} from './session-store.mjs';
import {randomUUID} from 'node:crypto';
import {timingSafeEqual} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildUstx,validatePlan,secondsAt} from '../src/vocal-core.js';
const key=process.env.JWOO_VOCAL_KEY||'',backendKey=process.env.OPENUTAU_API_KEY||'';
const desktopToken=process.env.JWOO_STUDIO_LAUNCH_TOKEN||'';delete process.env.JWOO_STUDIO_LAUNCH_TOKEN;
if(desktopToken&&(!/^[a-f0-9]{64}$/.test(desktopToken)||desktopToken===key))throw Error('Invalid desktop launch credential');
const desktopRoutes=new Map([['/voices','GET'],['/session','GET'],['/catalog','GET'],['/install/status','GET'],['/install','POST'],['/install/cancel','POST'],['/install/remove','POST'],['/install/retry','POST'],['/render','POST'],['/analyze','POST'],['/tune','POST'],['/timing','POST']]);
const origin=process.env.JWOO_ORIGIN||'';
const port=Number(process.env.JWOO_PORT||19470);if(![19470,19473].includes(port))throw Error('Invalid local engine port');
const renderer=process.env.JWOO_RENDERER||'', pairing=process.env.JWOO_PAIRING==='1';
const reviewOrigin=renderer&&process.env.JWOO_MANAGED_INSTALL==='1'&&process.env.JWOO_SESSION_FILE&&origin==='https://j-woo.production-cew.com'&&process.env.JWOO_REVIEW_ORIGIN==='http://127.0.0.1:19474'?'http://127.0.0.1:19474':null;
const liveRoutes=new Set(['/preview/open','/preview/step','/preview/close']);
const livePreview=desktopToken&&reviewOrigin&&process.env.JWOO_LIVE_PREVIEW_NATIVE
 ?createLivePreviewService(path.resolve(process.env.JWOO_LIVE_PREVIEW_NATIVE)):null;
if(livePreview)for(const route of liveRoutes)desktopRoutes.set(route,'POST');
const preparedRoute='/preview/prepare';
const preparedPreview=desktopToken&&reviewOrigin&&process.env.JWOO_LIVE_PREVIEW_PACKER
 ?createWorldPreparedService(path.resolve(process.env.JWOO_LIVE_PREVIEW_PACKER)):null;
if(preparedPreview)desktopRoutes.set(preparedRoute,'POST');
const run=promisify(execFile);
const backend=new URL(process.env.OPENUTAU_URL||'http://127.0.0.1:19471');
if(key.length<24||(!renderer&&!backendKey)||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)||backend.protocol!=='http:'||backend.hostname!=='127.0.0.1'||backend.port==='19470'||backend.pathname!=='/'||backend.username||backend.password||backend.search||backend.hash)throw Error('Configure JWOO_VOCAL_KEY (24+ chars), JWOO_ORIGIN, OPENUTAU_API_KEY and a separate loopback OPENUTAU_URL.');
async function registry(){const config=JSON.parse(await readFile(process.env.JWOO_MODELS||'vocal-engine/models.local.json','utf8'));
const allowed=new Map();
for(const m of config.voices||[]){
 if(!['korean-legacy','korean-g2p','diffsinger-dictionary'].includes(m.phonemizer??'korean-legacy')||typeof m.id!=='string'||!m.id||allowed.has(m.id)||!['남성','여성','기타'].includes(m.gender)||typeof m.label!=='string'||typeof m.credit!=='string'||!/^https:\/\//.test(m.termsUrl)||m.korean!==true||m.usageAccepted!==true||!Array.isArray(m.expressions)||m.expressions.some(x=>!['pitch','tenc','brec','pexp','vibrato'].includes(x)))throw Error('Invalid or unapproved model configuration');
 allowed.set(m.id,{id:m.id,label:m.label,gender:m.gender,credit:m.credit,termsUrl:m.termsUrl,expressions:m.expressions,noteEditVersion:1,...(m.usageScope==='private-noncommercial'?{usageScope:m.usageScope}:{}),phonemizer:m.phonemizer??'korean-legacy',...(typeof m.catalogId==='string'&&m.catalogId.length<=120&&/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(m.catalogId)?{catalogId:m.catalogId}:{})});
}return allowed;}
let rendering=false,installer=null,closing=false,analyzing=false;
const analysisService=process.env.JWOO_ANALYZER?createAnalysisService(process.env.JWOO_ANALYZER):null;
const timingService=process.env.JWOO_ANALYZER?createTimingService(process.env.JWOO_ANALYZER):null;
const session=process.env.JWOO_SESSION_FILE?await createSessionStore(process.env.JWOO_SESSION_FILE):null;
const instanceId=randomUUID();
const bearer=value=>typeof value==='string'&&value.startsWith('Bearer ')?value.slice(7):'';
const auth=(req)=>{const value=req.headers.authorization,a=Buffer.from(value||''),b=Buffer.from('Bearer '+key);if(a.length===b.length&&timingSafeEqual(a,b))return true;
 if(desktopToken){const d=Buffer.from('Bearer '+desktopToken);if(a.length===d.length&&timingSafeEqual(a,d))return !!reviewOrigin&&req.headers.origin===reviewOrigin&&desktopRoutes.get(req.url)===req.method;}
 return !!session?.matches(bearer(value));};
function liveAuth(req,service=livePreview,method='POST'){
 const value=Buffer.from(bearer(req.headers.authorization));
 const token=Buffer.from(desktopToken);
 return !!service&&req.headers.origin===reviewOrigin&&req.method===method&&
  value.length===token.length&&timingSafeEqual(value,token);
}
async function liveBody(req,limit){
 let n=0;const chunks=[];
 for await(const c of req){n+=c.length;if(n>limit)throw Object.assign(Error('PREVIEW_BODY_LIMIT'),{status:413});chunks.push(c);}
 return Buffer.concat(chunks);
}
const upstream=(path,options={})=>fetch(new URL(path,backend),{...options,headers:{'X-Api-Key':backendKey,...options.headers},redirect:'error',signal:AbortSignal.timeout(path.includes('render')?570000:8000)});
let voiceDiscovery=null;
// Opt-in managed profile only. Stage 3 owns the actual desktop onboarding.
if(process.env.JWOO_MANAGED_INSTALL==='1'){
 if(!renderer||(![19470].includes(port)&&!(process.env.CI==='true'&&port===19473)))throw Error('Managed installer requires the native single-writer bridge');
 installer=await createInstallManager({data:process.env.JWOO_ENGINE_DATA,registry:process.env.JWOO_MODELS,renderer,notify:()=>{voiceDiscovery=null;}});
}
async function voices(refresh=false){const allowed=await registry();if(refresh)voiceDiscovery=null;if(renderer){if(!voiceDiscovery)voiceDiscovery=run(renderer,['list'],{timeout:120000,maxBuffer:1024*1024}).then(r=>{const singers=JSON.parse(r.stdout);return singers.filter(s=>s.singerType==='DiffSinger');}).catch(e=>{voiceDiscovery=null;throw e;});return (await voiceDiscovery).filter(s=>allowed.has(s.id)).map(s=>({...allowed.get(s.id),expressions:Array.isArray(s.expressions)?s.expressions.filter(x=>['pitch','vibrato','pexp','brec','tenc','dyn','phoneme-timing'].includes(x)):[]}));}const [s,p]=await Promise.all([upstream('/api/singers'),upstream('/api/phonemizers')]);if(!s.ok||!p.ok)throw Error('Engine discovery failed');
 const singers=await s.json(),phonemizers=await p.json();if(!Array.isArray(singers)||!Array.isArray(phonemizers)||!phonemizers.some(x=>x.type==='OpenUtau.Core.DiffSinger.DiffSingerKoreanPhonemizer'))throw Error('Korean phonemizer unavailable');
 return singers.filter(s=>String(s.singerType).toLowerCase()==='diffsinger'&&allowed.has(s.id)).map(s=>allowed.get(s.id));}
async function body(req){let n=0;const chunks=[];for await(const c of req){n+=c.length;if(n>2*1024*1024)throw Error('Request too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function boundedWav(response,plan){
 if(!response.ok)throw Error('OpenUtau render failed');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>160*1024*1024)throw Error('WAV too large');chunks.push(Buffer.from(chunk));}
 const last=plan.notes.at(-1);
 return validateRenderedWav(Buffer.concat(chunks),secondsAt(plan,last.position+last.duration),secondsAt(plan,plan.duration));
}
let pairBusy=false,lastPair=0;
async function renderNative(ustx,plan){
 const dir=await mkdtemp(path.join(tmpdir(),'jwoo-vocal-'));try{
 const input=path.join(dir,'guide.ustx'),output=path.join(dir,'guide.wav');
 await writeFile(input,ustx,{mode:0o600,flag:'wx'});
 // A fresh per-render cache prevents sharing stale or partially generated PCM/tensors.
 try{
  await run(renderer,['render',input,output],{env:{...process.env,JWOO_ENGINE_CACHE:path.join(dir,'cache')},timeout:550000,maxBuffer:1024*1024});
 }catch(error){
  // Safe machine-readable failure metadata. The diagnostic is local, never returned to the website.
  const code=typeof error.code==='number'?error.code:typeof error.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:null;
  const signal=typeof error.signal==='string'&&/^SIG[A-Z0-9]+$/.test(error.signal)?error.signal:null;
  const stderr=String(error.stderr||'').split(/\r?\n/).filter(s=>/^[A-Za-z]+Exception:|^RENDER_PHRASES=|^NATIVE_FRAME=/.test(s)) .slice(0,13).map(s=>s.replaceAll(dir,'<render-temp>').slice(0,300));
  console.error('NATIVE_RENDER_FAILURE '+JSON.stringify({code,signal,killed:!!error.killed,stderr}));
  throw Error('Native renderer process failed');
 }
 const size=(await stat(output)).size;if(size>160*1024*1024||size<44)throw Error('Invalid output length');
 const last=plan.notes.at(-1);
 return validateRenderedWav(await readFile(output),secondsAt(plan,last.position+last.duration),secondsAt(plan,plan.duration));
 }finally{await rm(dir,{recursive:true,force:true});}
}
const server=http.createServer(async(req,res)=>{
 const json=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
 if(req.headers.host!==('127.0.0.1:'+port)||(req.headers.origin!==origin&&(!reviewOrigin||req.headers.origin!==reviewOrigin))){json(403,{error:'Origin denied'});return;}
 if(closing){json(503,{error:'Engine stopping'});return;}
 res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin');res.setHeader('Cache-Control','no-store');
 if(req.method==='OPTIONS'){
  const previewPreflight=req.headers.origin===reviewOrigin&&((livePreview&&liveRoutes.has(req.url))||(preparedPreview&&req.url===preparedRoute));
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers',(livePreview||preparedPreview)&&req.headers.origin===reviewOrigin?'Authorization, Content-Type, X-JWOO-Source-SHA':'Authorization, Content-Type');
  if(previewPreflight)res.setHeader('Access-Control-Max-Age','120');
  res.setHeader('Access-Control-Allow-Private-Network','true');res.writeHead(204);res.end();return;
 }
 if(req.method==='GET'&&req.url==='/health'){json(200,{engine:'jwoo-vocal',version:2,pairing,managedInstall:!!installer,revocableSession:!!session,instanceId,releaseVersion:'5.4',reviewSite:!!reviewOrigin,audioAnalysis:!!analysisService,audioTuning:!!analysisService,audioTiming:!!timingService,...(livePreview&&req.headers.origin===reviewOrigin?{livePitchPreview:true}:{}),...(preparedPreview&&req.headers.origin===reviewOrigin?{livePreparedPreview:true}:{})});return;}
 if(req.method==='POST'&&req.url==='/pair'&&pairing){
  if(pairBusy||Date.now()-lastPair<15000){json(429,{error:'Pairing busy'});return;}
  pairBusy=true;lastPair=Date.now();
  try{if(process.platform==='win32'){const command="Add-Type -AssemblyName System.Windows.Forms; if ([System.Windows.Forms.MessageBox]::Show('Allow J-WOO to connect to this computer?','J-WOO Vocal Engine','YesNo','Question') -ne 'Yes') { exit 1 }";await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{timeout:60000,windowsHide:true});}else await run('/usr/bin/osascript',['-e','display dialog "J-WOO 웹사이트가 이 Mac의 보컬 엔진에 연결하려고 합니다. 이 연결을 승인할까요?" buttons {"거부", "연결 승인"} default button "연결 승인" cancel button "거부"'],{timeout:60000});json(200,{key:session?await session.issue():key});}catch{json(403,{error:'Pairing denied'});}finally{pairBusy=false;}return;
 }
 if(!auth(req)){json(401,{error:'Unauthorized'});return;}
 try{
 if(session&&req.method==='GET'&&req.url==='/session'){json(200,{authorized:true,instanceId});return;}
 if(session&&req.method==='POST'&&req.url==='/disconnect'){
  if(bridgeBusy()){json(409,{error:'ENGINE_BUSY'});return;}
  if(!(await session.revoke(bearer(req.headers.authorization)))){json(401,{error:'Unauthorized'});return;}
  analysisService?.clear();timingService?.clear();preparedPreview?.clear();json(200,{revoked:true});return;
 }
 if(installer){
  if(req.method==='GET'&&req.url==='/catalog'){json(200,{models:await installer.list()});return;}
  if(req.method==='GET'&&req.url==='/install/status'){json(200,{job:installer.status()});return;}
  if(req.method==='POST'&&['/install','/install/cancel','/install/retry','/install/remove'].includes(req.url)){
   if(rendering||analyzing){json(409,{error:'RENDER_BUSY'});return;}
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){json(415,{error:'JSON_REQUIRED'});return;}
   const x=await body(req);
   if(closing){json(503,{error:'Engine stopping'});return;}
   if(!auth(req)){json(401,{error:'Unauthorized'});return;}
   // A render can begin while the request body is streaming.
   if(rendering||analyzing){json(409,{error:'RENDER_BUSY'});return;}
   if(!['/install','/install/remove'].includes(req.url)&&(!x||Object.keys(x).join(',')!=='jobId'||typeof x.jobId!=='string')){json(400,{error:'INVALID_REQUEST'});return;}
   const job=req.url==='/install'?installer.start(x):req.url==='/install/remove'?installer.remove(x):req.url==='/install/cancel'?installer.cancel(x.jobId):installer.retry(x.jobId);
   json(202,{job});return;
  }
 }
 if(preparedPreview&&req.url===preparedRoute){
  if(!liveAuth(req,preparedPreview)){json(403,{error:'PREVIEW_DESKTOP_ONLY'});return;}
  if(!/^audio\/wav(?:;|$)/i.test(req.headers['content-type']||'')){json(415,{error:'PREVIEW_CONTENT_TYPE'});return;}
  if(rendering||analyzing||installer?.busy()){json(409,{error:'ENGINE_BUSY'});return;}
  const aborter=new AbortController(),onClose=()=>aborter.abort();
  res.once('close',onClose);analyzing=true;
  try{
   const raw=await liveBody(req,WORLD_PREPARED_WAV_LIMIT);
   if(closing||!liveAuth(req,preparedPreview)){if(!res.destroyed)json(403,{error:'PREVIEW_DESKTOP_ONLY'});return;}
   const out=await preparedPreview.prepare(raw,req.headers['x-jwoo-source-sha'],{signal:aborter.signal});
   if(res.destroyed)return;
   res.setHeader('Access-Control-Expose-Headers','X-JWOO-Source-SHA, X-JWOO-Prepared-Hit');
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':out.packed.length,
    'X-JWOO-Source-SHA':out.sha,'X-JWOO-Prepared-Hit':out.hit?'1':'0'});res.end(out.packed);return;
  }catch(e){if(!res.destroyed)json(e?.status||422,{error:e?.status?e.message:'PREPARED_WORLD_FAILED'});return;}
  finally{res.off('close',onClose);analyzing=false;}
 }
 if(livePreview&&liveRoutes.has(req.url)){
  if(!liveAuth(req)){json(403,{error:'PREVIEW_DESKTOP_ONLY'});return;}
  const open=req.url==='/preview/open',requestAt=performance.now();
  const type=open?/^audio\/wav(?:;|$)/i:/^application\/json(?:;|$)/i;
  if(!type.test(req.headers['content-type']||'')){json(415,{error:'PREVIEW_CONTENT_TYPE'});return;}
  try{
   const raw=await liveBody(req,open?LIVE_WAV_LIMIT:8192);
   if(closing||!liveAuth(req)){json(403,{error:'PREVIEW_DESKTOP_ONLY'});return;}
   if(open){
    if(rendering||analyzing||installer?.busy()){json(409,{error:'ENGINE_BUSY'});return;}
    json(200,await livePreview.start(raw,req.headers['x-jwoo-source-sha']));return;
   }
   let m;try{m=JSON.parse(raw);}catch{json(400,{error:'PREVIEW_JSON'});return;}
   if(req.url==='/preview/close'){
    if(!m||Object.keys(m).join(',')!=='epoch'){json(400,{error:'PREVIEW_COMMAND'});return;}
    await livePreview.stop(m.epoch);json(200,{closed:true});return;
   }
   const out=await livePreview.step(m);
   res.setHeader('Access-Control-Expose-Headers','X-JWOO-Epoch, X-JWOO-Revision, X-JWOO-Start, X-JWOO-Step-Ms');
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':out.pcm.length,
    'X-JWOO-Epoch':out.epoch,'X-JWOO-Revision':String(out.revision),'X-JWOO-Start':String(out.start),
    'X-JWOO-Step-Ms':(performance.now()-requestAt).toFixed(3)});
   res.end(out.pcm);return;
  }catch(e){json(e?.status||422,{error:e?.status?e.message:'PREVIEW_FAILED'});return;}
 }
 if(req.method==='GET'&&req.url==='/voices'){const models=await voices(true);json(200,{voices:liveAuth(req,preparedPreview,'GET')?[preparedTestVoice,...models]:models});return;}
 if(req.method==='POST'&&req.url==='/timing'){
  if(!timingService){json(503,{error:'TIMING_UNAVAILABLE'});return;}
  if(rendering||analyzing||installer?.busy()){json(409,{error:'ENGINE_BUSY'});return;}
  if(!/^application\/octet-stream(?:;|$)/i.test(req.headers['content-type']||'')){json(415,{error:'TIMING_BODY_REQUIRED'});return;}
  analyzing=true;
  try{
   const input=await readTuneBody(req);if(!auth(req)){json(401,{error:'Unauthorized'});return;}
   const {wav,hits,misses}=await timingService.transform(input);
   if(!auth(req)){timingService.clear();json(401,{error:'Unauthorized'});return;}
   res.setHeader('Access-Control-Expose-Headers','X-JWOO-Timing-Hits, X-JWOO-Timing-Misses');
   res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length,'X-JWOO-Timing-Hits':String(hits),'X-JWOO-Timing-Misses':String(misses)});res.end(wav);
  }finally{analyzing=false;}return;
 }
 if(req.method==='POST'&&req.url==='/tune'){
  if(!analysisService){json(503,{error:'TUNER_UNAVAILABLE'});return;}
  if(rendering||analyzing||installer?.busy()){json(409,{error:'ENGINE_BUSY'});return;}
  if(!/^application\/octet-stream(?:;|$)/i.test(req.headers['content-type']||'')){json(415,{error:'TUNING_BODY_REQUIRED'});return;}
  analyzing=true;
  try{
   const input=await readTuneBody(req);if(!auth(req)){json(401,{error:'Unauthorized'});return;}
   const wav=await tuneWav(process.env.JWOO_ANALYZER,analysisService,input);
   if(!auth(req)){analysisService.clear();json(401,{error:'Unauthorized'});return;}
   res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length});res.end(wav);
  }finally{analyzing=false;}return;
 }
 if(req.method==='POST'&&req.url==='/analyze'){
  if(!analysisService){json(503,{error:'ANALYZER_UNAVAILABLE'});return;}
  if(rendering||analyzing||installer?.busy()){json(409,{error:'ENGINE_BUSY'});return;}
  if(!/^audio\/wav(?:;|$)/i.test(req.headers['content-type']||'')){json(415,{error:'WAV_REQUIRED'});return;}
  analyzing=true;
  try{
   const bytes=await readAnalysisBody(req);if(!auth(req)){json(401,{error:'Unauthorized'});return;}
   const result=await analysisService.analyze(bytes);
   if(!auth(req)){analysisService.clear();json(401,{error:'Unauthorized'});return;}
   res.setHeader('Access-Control-Expose-Headers','X-JWOO-Analysis-Cache');
   res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(result.body),'X-JWOO-Analysis-Cache':result.hit?'hit':'miss'});res.end(result.body);
  }finally{analyzing=false;}return;
 }
 if(req.method==='POST'&&req.url==='/render'){
  if(rendering||analyzing||installer?.busy()){json(409,{error:'Engine busy'});return;}
  rendering=true;
  try{const x=await body(req);if(!auth(req)){json(401,{error:'Unauthorized'});return;}validatePlan(x.plan);if(x.modelId===preparedTestVoice.id){
   if(!liveAuth(req,preparedPreview)){json(403,{error:'PREVIEW_DESKTOP_ONLY'});return;}
   const wav=preparedTestWav(x.plan);res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length});res.end(wav);return;
  }const model=(await voices()).find(v=>v.id===x.modelId);if(!model)throw Error('Model unavailable');const ustx=buildUstx(x.plan,model,x.style);const form=new FormData();form.append('file',new Blob([ustx],{type:'text/yaml'}),'jwoo.ustx');const wav=renderer?await renderNative(ustx,x.plan):await boundedWav(await upstream('/api/project/render?format=wav',{method:'POST',body:form}),x.plan);res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length});res.end(wav);}
  finally{rendering=false;}return;
 }
 json(404,{error:'Not found'});
 }catch(e){if(e instanceof InstallError){json(e.status,{error:e.code});return;}console.error('Vocal engine:',e.message);if(!res.headersSent)json(422,{error:'Vocal engine request failed'});else res.end();}
});
server.requestTimeout=30000;server.headersTimeout=10000;
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
console.log('J-WOO vocal bridge on loopback port '+port);
export function bridgeBusy(){return rendering||analyzing||pairBusy||!!installer?.busy();}
export async function stopBridge(){if(closing||bridgeBusy())return false;closing=true;preparedPreview?.close();await livePreview?.close();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));return true;}
