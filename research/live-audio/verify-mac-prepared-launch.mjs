// Hosted smoke of the real stock Electron app with the real candidate engine.
// Automated startup and graph state do not establish physical output latency.
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {_electron as electron} from 'playwright';
const root=resolve(process.argv[2]||'.');
if(process.platform!=='darwin'||process.arch!=='arm64'||process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||root!==join(process.env.RUNNER_TEMP,'jwoo-prepared-mac'))throw Error('Hosted Apple Silicon only');
const manifest=JSON.parse(await readFile(join(root,'J-WOO-DEV-MANIFEST.json'),'utf8'));
assert.equal(manifest.revision,process.env.GITHUB_SHA);
assert.equal(manifest.nativeAcceptance,false);
assert.equal(manifest.eligibleForDelivery,false);
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('JWOO_')&&!k.startsWith('OPENUTAU_')&&!['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'].includes(k)));
Object.assign(env,{JWOO_DESKTOP_DEV_PREPARED:'1',JWOO_DESKTOP_DEV_PAYLOAD:join(root,'JwooPayload')});
const app=await electron.launch({executablePath:join(root,'Electron.app','Contents','MacOS','Electron'),args:[join(root,'App')],env,timeout:120000});
try{
 const page=await app.firstWindow({timeout:180000});
 await page.waitForURL('http://127.0.0.1:19474/?studio=desktop',{timeout:30000});
 const appState=await app.evaluate(({app})=>({packaged:app.isPackaged,profile:app.getPath('userData')}));
 assert.equal(appState.packaged,false);
 assert.ok(appState.profile.endsWith('/J-WOO Studio Prepared Preview Dev'));
 const unauthorized=await fetch('http://127.0.0.1:19470/preview/prepare',{method:'POST',headers:{Origin:'http://127.0.0.1:19474'}});
 // The review origin is allowed; the unauthenticated request must stop at the auth gate.
 assert.equal(unauthorized.status,401);
 assert.deepEqual(await unauthorized.json(),{error:'Unauthorized'});
 // Observe the real worklet PCM in this isolated fixture; don't change its
 // normal output path or infer what a physical device would play.
 await page.addInitScript(()=>{
  window.preparedSmokeTaps=[];
  const Native=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Native{
   constructor(context,name,options){
    super(context,name,options);if(name!=='jwoo-world-research')return;
    const state={edits:[],frames:[],rate:context.sampleRate,prepares:0};
    const send=this.port.postMessage.bind(this.port);
    this.port.postMessage=(m,transfer)=>{
     if(m.type==='prepare')state.prepares++;
     if(m.type==='edit')state.edits.push({at:context.currentTime,peak:Math.max(...m.cents.map(Math.abs))});
     return send(m,transfer);
    };
    const tap=context.createScriptProcessor(1024,1,1);
    const mute=context.createGain();
    mute.gain.value=0;
    tap.onaudioprocess=e=>{state.frames.push({at:e.playbackTime,pcm:Array.from(e.inputBuffer.getChannelData(0))});};
    this.connect(tap);tap.connect(mute);mute.connect(context.destination);
    window.preparedSmokeTaps.push(state);
   }
  };
 });
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('#file-input').setInputFiles(join(root,'J-WOO-Prepared-Test-Signal.musicxml'));
 await page.waitForFunction(()=>document.querySelector('#message')?.textContent?.includes('악보가 준비되었습니다.'));
 await page.locator('.jwoo-vocal-launch').click();
 const dialog=page.locator('.jwoo-vocal-dialog');
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('설치 보컬 1종'));
 await dialog.locator('[data-render]').click();
 await page.waitForFunction(()=>document.querySelector('[data-analysis-panel]')?.dataset.analysisState==='ready',{},{timeout:40000});
 await dialog.locator('[data-tuning-action=smart]').click();
 await dialog.locator('[data-studio-action=play-live]').click();
 await page.waitForFunction(()=>document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing',{},{timeout:12000});
 await page.waitForFunction(()=>Number(document.querySelector('[data-analysis-panel]')?.dataset.studioPosition)>.2,{},{timeout:6000});
 const canvas=dialog.locator('[data-analysis-canvas]');
 const box=await canvas.boundingBox();
 assert.ok(box,'The integrated editor must be visible');
 const bottom=await canvas.evaluate(c=>Number(c.dataset.pitchBottom));
 const x=box.x+box.width*.27,mid=box.y+(22+bottom)/2;
 for(const offset of [0,10,-10,20,-20,30,-30]){
  await page.mouse.move(x,mid+offset);await page.mouse.down();
  if(await canvas.getAttribute('data-smart-gesture')==='captured')break;
  await page.mouse.up();
 }
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'captured');
 const initial=await page.evaluate(()=>window.preparedSmokeTaps[0]?.frames.length??0);
 assert.ok(initial>=4,'The prepared worklet must output PCM before editing');
 await page.mouse.move(x,mid-68);
 await page.waitForFunction(()=>{const t=window.preparedSmokeTaps[0];const e=t?.edits.find(v=>v.peak>=100);return e&&t.frames.at(-1)?.at>e.at+.26;},{},{timeout:5000});
 async function pitchFor(which){
  return page.evaluate(which=>{
   const t=window.preparedSmokeTaps[0];
   const at=(which==='undo'?t.edits.at(-1):t.edits.find(v=>v.peak>=100)).at;
   function hz(a,b){
    const pcm=t.frames.filter(f=>f.at>=a&&f.at<b).flatMap(f=>f.pcm),cross=[];
    for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)cross.push(i);
    if(cross.length<3)return null;
    const periods=cross.slice(1).map((v,i)=>v-cross[i]).sort((a,b)=>a-b);
    return t.rate/periods[periods.length>>1];
   }
   return {original:hz(at-.15,at-.05),edited:hz(at+.12,at+.23),revisions:t.edits.length};
  },which);
 }
 const observation=await pitchFor('drag');
 assert.ok(observation.original&&observation.edited>observation.original*1.07,JSON.stringify(observation));
 await page.mouse.up();
 assert.equal(await canvas.getAttribute('data-smart-gesture'),'pitch-commit');
 await page.waitForFunction(()=>window.preparedSmokeTaps[0]?.edits.length>0&&document.querySelector('[data-tuning-panel]')?.dataset.livePreview==='playing');
 await page.waitForTimeout(120);
 const graph=await page.evaluate(()=>window.preparedSmokeTaps.map(t=>({prepares:t.prepares,revisions:t.edits.length})));
 assert.deepEqual(graph,[{prepares:1,revisions:observation.revisions}]);
 console.log('MAC_PREPARED_STUDIO_REAL_NATIVE_STARTUP_PASS',manifest.revision,'preparedGraph=true physical=false logic=false');
 console.log('MAC_PREPARED_STUDIO_DRAG_PCM_PASS',JSON.stringify({...observation,physical:false}));
 await dialog.locator('[data-tuning-action=undo]').click();
 await page.waitForFunction(count=>{
  const t=window.preparedSmokeTaps[0],e=t?.edits.at(-1);
  return t?.edits.length===count+1&&e.peak===0&&t.frames.at(-1)?.at>e.at+.26;
 },observation.revisions,{timeout:5000});
 const restored=await pitchFor('undo');
 assert.ok(restored.edited&&Math.abs(restored.edited/observation.original-1)<.04,JSON.stringify(restored));
 assert.deepEqual(await page.evaluate(()=>window.preparedSmokeTaps.map(t=>t.prepares)),[1]);
 console.log('MAC_PREPARED_STUDIO_UNDO_PCM_PASS',JSON.stringify({restored:restored.edited,physical:false}));
}finally{
 // Handle the confirmation even if the test failed before its last action.
 const proc=app.process();
 if(proc.exitCode===null&&proc.signalCode===null){
  const cleanup=setTimeout(()=>{if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM');},5000);
  try{await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1});}).catch(()=>{});await app.close().catch(()=>{});}
  finally{clearTimeout(cleanup);}
 }
}
