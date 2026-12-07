// Assemble a separate unsigned Windows x64 Studio candidate from the existing
// native engine stage and pinned Electron distribution. Never modifies either input.
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {lstat,mkdir,cp,rename,rm,writeFile,readdir,realpath,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const payloadParts=['engine','runtime','src','licenses','vocal-engine','package.json'];
const required=[
 'engine/JwooRender.exe','engine/jwoo_world_analysis.exe','runtime/node.exe',
 'src/vocal-core.js','src/vocal-workflow.js','src/vocal-analysis.js','src/vocal-tuning.js','src/vocal-timing.js',
 'vocal-engine/desktop-bootstrap.mjs','vocal-engine/desktop-entry.mjs','vocal-engine/server.mjs','vocal-engine/review-site/index.html',
 'licenses/Node-LICENSE.txt','licenses/OpenUtau-LICENSE.txt','package.json'
];
async function file(p){const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||!s.size)throw Error('Missing or invalid package file: '+path.basename(p));}
async function directory(p){const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Invalid package directory: '+path.basename(p));}
async function scan(root,rel='',rows=[]){
 for(const e of (await readdir(path.join(root,rel),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  const sub=path.join(rel,e.name),absolute=path.join(root,sub),s=await lstat(absolute);
  if(s.isSymbolicLink())throw Error('Symlink not allowed in Windows package: '+sub);
  if(s.isDirectory())await scan(root,sub,rows);
  else if(s.isFile()){
   const bytes=await readFile(absolute);
   rows.push({path:sub.split(path.sep).join('/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  }else throw Error('Unsupported package entry: '+sub);
 }
 return rows;
}
function below(parent,child){const rel=path.relative(parent,child);return rel===''||(!rel.startsWith('..')&&!path.isAbsolute(rel));}
export async function assembleWindowsStudio({stage,electronDist,out}){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 packaging only');
 stage=await realpath(stage);electronDist=await realpath(electronDist);
 const parent=await realpath(path.dirname(path.resolve(out)));out=path.join(parent,path.basename(path.resolve(out)));
 if([stage,electronDist,HERE].some(root=>below(root,out)||below(out,root)))throw Error('Package output overlaps input');
 await file(path.join(electronDist,'electron.exe'));await file(path.join(electronDist,'LICENSE'));
 await directory(path.join(electronDist,'resources'));
 for(const name of required)await file(path.join(stage,name));
 for(const name of payloadParts.filter(n=>n!=='package.json'))await directory(path.join(stage,name));
 // Reject untrusted links before copying. No voice models or user profiles are sourced.
 for(const name of payloadParts.filter(n=>n!=='package.json'))await scan(path.join(stage,name));
 await scan(electronDist);
 await mkdir(out,{recursive:false});
 try{
  await cp(electronDist,out,{recursive:true,force:false,errorOnExist:true});
  await rename(path.join(out,'electron.exe'),path.join(out,'J-WOO Studio.exe'));
  const resources=path.join(out,'resources'),app=path.join(resources,'app'),payload=path.join(resources,'JwooPayload');
  await rm(path.join(resources,'default_app.asar'),{force:true});
  await mkdir(app);await mkdir(payload);
  await writeFile(path.join(app,'package.json'),JSON.stringify({name:'jwoo-studio-desktop',productName:'J-WOO Studio',version:'5.4.0',main:'main.cjs',private:true},null,2)+'\n',{flag:'wx'});
  for(const name of ['main.cjs','policy.cjs','preload.cjs'])await cp(path.join(HERE,name),path.join(app,name),{force:false,errorOnExist:true});
  for(const name of payloadParts)await cp(path.join(stage,name),path.join(payload,name),{recursive:true,force:false,errorOnExist:true});
  const manifest=await scan(out);
  for(const name of required)await file(path.join(payload,name));
  await writeFile(path.join(out,'J-WOO-PACKAGE-MANIFEST.json'),JSON.stringify({format:1,platform:'win-x64',signature:'unsigned',nativeAcceptance:false,files:manifest},null,2)+'\n',{flag:'wx'});
  return {executable:path.join(out,'J-WOO Studio.exe'),files:manifest.length};
 }catch(e){await rm(out,{recursive:true,force:true,maxRetries:3,retryDelay:200});throw e;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==5)throw Error('Usage: node desktop/package-windows.mjs <engine-stage> <electron-dist> <new-output-folder>');
 const result=await assembleWindowsStudio({stage:process.argv[2],electronDist:process.argv[3],out:process.argv[4]});
 console.log('JWOO_WINDOWS_PACKAGE_ASSEMBLED files='+result.files+' signature=unsigned nativeAcceptance=false');
}
