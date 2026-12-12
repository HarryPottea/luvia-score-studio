'use strict';
const {app,BrowserWindow,session,dialog,Menu}=require('electron');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {lstat,realpath}=require('node:fs/promises');
const {mkdirSync}=require('node:fs');
const {randomBytes}=require('node:crypto');
const {SITE,isStudioNavigation,requestPolicy,authorizeHeaders}=require('./policy.cjs');
const win=process.platform==='win32',mac=process.platform==='darwin';
const preparedDev=!app.isPackaged&&process.env.JWOO_DESKTOP_DEV_PREPARED==='1';
const hostedTrace=preparedDev&&process.env.CI==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted';
// Bounded phase labels only, no keys, paths, request bodies or user data.
const traceClose=phase=>{if(hostedTrace){globalThis.jwooCloseTrace??=[];if(globalThis.jwooCloseTrace.length<32)globalThis.jwooCloseTrace.push(phase);}};
let child=null,window=null,key='',ready=false,quitting=false,finished=false,deadline=null,buffer='',closingPrompt=false;
app.setName('J-WOO Studio');
if(preparedDev){
 const isolatedProfile=path.join(app.getPath('appData'),'J-WOO Studio Prepared Preview Dev');
 mkdirSync(isolatedProfile,{recursive:true,mode:0o700});app.setPath('userData',isolatedProfile);
}
app.enableSandbox();
if(!app.requestSingleInstanceLock()){app.quit();}
else{
 app.on('second-instance',()=>{if(window&&!window.isDestroyed()){if(window.isMinimized())window.restore();window.focus();}});
 app.on('before-quit',e=>{if(!finished&&child){e.preventDefault();void requestClose();}});
 app.whenReady().then(start).catch(fail);
}
function fail(error){
 clearTimeout(deadline);key='';
 if(window&&!window.isDestroyed())window.hide();
 dialog.showErrorBox('J-WOO Studio','시작하지 못했습니다. 기존 엔진이 실행 중인지 확인해 주세요. ('+(error?.code==='EADDRINUSE'?'PORT_IN_USE':'STARTUP_FAILED')+')');
 if(child){quitting=true;child.stdin.end();}else{finished=true;app.quit();}
}
async function requestClose(){
 if(quitting||closingPrompt)return;
 closingPrompt=true;
 try{
  const options={type:'question',buttons:['계속 편집','종료'],defaultId:0,cancelId:0,message:'J-WOO Studio를 종료하시겠습니까?',detail:'저장하지 않은 편집은 잃을 수 있습니다. 종료하기 전에 프로젝트를 저장해 주세요.'};
  traceClose('PROMPT');
  const answer=await (window&&!window.isDestroyed()?dialog.showMessageBox(window,options):dialog.showMessageBox(options));
  if(answer.response!==1){traceClose('CANCELLED');return;}
  traceClose('CONFIRMED');quitting=true;
  if(child&&!child.stdin.destroyed){traceClose('STOP_SENT');child.stdin.write('STOP\n');}else{finished=true;app.quit();}
 }finally{closingPrompt=false;}
}
async function openWindow(){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid launch credential');
 // A dedicated on-disk partition retains explicit project checkpoints across
 // restarts; never share the default browser session or persist the launch key.
 const isolated=session.fromPartition('persist:jwoo-desktop-local',{cache:false});
 isolated.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 isolated.setPermissionCheckHandler(()=>false);
 window=new BrowserWindow({title:'J-WOO Studio',width:1440,height:900,minWidth:1024,minHeight:640,show:false,backgroundColor:'#efeee8',webPreferences:{session:isolated,preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,devTools:false}});
 const owner=window.webContents.id;
 isolated.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!requestPolicy(details,owner,preparedDev)}));
 isolated.webRequest.onBeforeSendHeaders((details,callback)=>{
  try{const headers=authorizeHeaders(details,owner,key,preparedDev);callback({requestHeaders:headers||details.requestHeaders});}
  catch{callback({cancel:true});}
 });
 window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 window.webContents.on('will-navigate',(e,url)=>{if(!isStudioNavigation(url))e.preventDefault();});
 window.webContents.on('will-redirect',(e,url)=>{if(!isStudioNavigation(url))e.preventDefault();});
 window.webContents.on('will-attach-webview',e=>e.preventDefault());
 window.webContents.on('render-process-gone',()=>{void requestClose();});
 // The native save dialog is associated only with a local-window initiated download.
 isolated.on('will-download',(event,item,contents)=>{
  if(contents.id!==owner||!item.getURL().startsWith('blob:'+SITE+'/')){event.preventDefault();return;}
  const name=path.basename(item.getFilename());
  const selected=dialog.showSaveDialogSync(window,{title:'J-WOO Studio 파일 저장',defaultPath:path.join(app.getPath('documents'),name)});
  if(!selected){event.preventDefault();return;}
  item.setSavePath(selected);
  item.once('done',(_event,state)=>{if(state!=='completed')dialog.showErrorBox('저장 실패','파일 저장이 완료되지 않았습니다.');});
 });
 window.on('close',e=>{if(!finished){e.preventDefault();void requestClose();}});
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'J-WOO Studio',submenu:[{label:'종료',accelerator:mac?'Cmd+Q':'Alt+F4',click:()=>void requestClose()}]},{label:'편집',submenu:[{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'보기',submenu:[{role:'togglefullscreen'},{role:'minimize'}]}]));
 await window.loadURL(SITE+'/?studio=desktop');
 window.maximize();window.show();
}
async function start(){
 if(!win&&!mac)throw Error('Unsupported platform');
 if(win&&!process.env.LOCALAPPDATA)throw Error('Missing profile');
 const root=await realpath(app.isPackaged?path.join(process.resourcesPath,'JwooPayload'):process.env.JWOO_DESKTOP_DEV_PAYLOAD||path.join(__dirname,'JwooPayload'));
 const runtime=path.join(root,'runtime',win?'node.exe':'node'),bootstrap=path.join(root,'vocal-engine','desktop-bootstrap.mjs');
 for(const f of [runtime,bootstrap]){const s=await lstat(f);if(!s.isFile()||s.isSymbolicLink())throw Error('Invalid payload');}
 const env={...process.env};for(const k of Object.keys(env))if(k.startsWith('JWOO_')||k.startsWith('OPENUTAU_')||['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE'].includes(k))delete env[k];
 key=randomBytes(32).toString('hex');env.JWOO_STUDIO_LAUNCH_TOKEN=key;
 if(preparedDev)env.JWOO_DESKTOP_DEV_PREPARED='1';
 child=spawn(runtime,[bootstrap],{cwd:root,env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});
 child.stdin.on('error',()=>{});child.stderr.resume();
 child.on('error',fail);
 child.stdout.setEncoding('utf8');
 child.stdout.on('data',chunk=>{
  buffer+=chunk;let i;
  while((i=buffer.indexOf('\n'))!==-1){
   const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);
   if(line==='JWOO_DESKTOP_READY'&&!ready){ready=true;clearTimeout(deadline);void openWindow().catch(fail);}
   else if(line==='JWOO_DESKTOP_BUSY'){traceClose('ENGINE_BUSY');quitting=false;if(window)void dialog.showMessageBox(window,{message:'설치 또는 가창 처리 중입니다. 완료 후 종료해 주세요.'});}
   else if(line==='JWOO_DESKTOP_STOPPED'){traceClose('ENGINE_STOPPED');}
   else if(line.startsWith('JWOO_CLOSE_PHASE_')&&/^JWOO_CLOSE_PHASE_(BRIDGE|REVIEW|BUSY)$/.test(line)){traceClose(line);}
   else if(line==='JWOO_DESKTOP_ERROR'&&!ready)fail(Error('Engine startup'));
  }
  if(buffer.length>8192)buffer='';
 });
 child.on('close',()=>{traceClose('CHILD_CLOSED');clearTimeout(deadline);child=null;key='';finished=true;if(!quitting&&ready)dialog.showErrorBox('J-WOO Studio','로컬 엔진이 종료되었습니다. 앱을 다시 시작해 주세요.');app.quit();});
 deadline=setTimeout(()=>fail(Error('Startup timeout')),180000);
}
