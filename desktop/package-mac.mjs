// Separate private macOS Studio candidate; preserve framework symlinks and
// existing engine layout. Ad-hoc signing is not Developer ID/notarization.
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {lstat,mkdir,rm,writeFile,readdir,realpath,readFile,readlink,cp,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const parts=['engine','runtime','src','licenses','vocal-engine','package.json'];
const required=['engine/JwooRender','engine/jwoo_world_analysis','runtime/node','src/vocal-core.js','src/vocal-workflow.js','src/vocal-analysis.js','src/vocal-tuning.js','src/vocal-timing.js','vocal-engine/desktop-bootstrap.mjs','vocal-engine/desktop-entry.mjs','vocal-engine/server.mjs','vocal-engine/review-site/index.html','licenses/Node-LICENSE.txt','licenses/OpenUtau-LICENSE.txt','package.json'];
const below=(parent,child)=>{const r=path.relative(parent,child);return r===''||(!r.startsWith('..')&&!path.isAbsolute(r));};
const cmd=(exe,args)=>execFileSync(exe,args,{stdio:'pipe',timeout:120000});
async function file(p){const s=await lstat(p);if(!s.isFile()||s.isSymbolicLink()||!s.size)throw Error('Missing or invalid file: '+path.basename(p));}
async function directory(p){const s=await lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Invalid directory: '+path.basename(p));}
async function scan(root,rel='',rows=[]){
 for(const e of (await readdir(path.join(root,rel),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  const sub=path.join(rel,e.name),p=path.join(root,sub),s=await lstat(p);
  if(s.isSymbolicLink()){
   const target=await readlink(p);if(path.isAbsolute(target)||!below(root,await realpath(p)))throw Error('External symlink: '+sub);
   rows.push({path:sub,symlink:target});
  }else if(s.isDirectory())await scan(root,sub,rows);
  else if(s.isFile()){const b=await readFile(p);rows.push({path:sub,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});}
  else throw Error('Unsupported entry: '+sub);
 }return rows;
}
export async function assembleMacStudio({stage,electronDist,out}){
 if(process.platform!=='darwin'||!['arm64','x64'].includes(process.arch))throw Error('macOS packaging only');
 stage=await realpath(stage);electronDist=await realpath(electronDist);
 const parent=await realpath(path.dirname(path.resolve(out)));out=path.join(parent,path.basename(path.resolve(out)));
 if(!out.endsWith('.app')||[stage,electronDist,HERE].some(p=>below(p,out)||below(out,p)))throw Error('Invalid or overlapping output');
 const electronApp=path.join(electronDist,'Electron.app');
 await file(path.join(electronApp,'Contents','MacOS','Electron'));
 await file(path.join(electronApp,'Contents','Info.plist'));await file(path.join(electronDist,'LICENSE'));
 for(const name of required)await file(path.join(stage,name));
 for(const name of parts.filter(n=>n!=='package.json')){await directory(path.join(stage,name));await scan(path.join(stage,name));}
 await scan(electronApp);
 await mkdir(out);
 try{
  cmd('/usr/bin/ditto',[electronApp,out]);
  const resources=path.join(out,'Contents','Resources'),app=path.join(resources,'app'),payload=path.join(resources,'JwooPayload');
  await rm(path.join(resources,'default_app.asar'),{force:true});await mkdir(app);await mkdir(payload);
  await writeFile(path.join(app,'package.json'),JSON.stringify({name:'jwoo-studio-desktop',productName:'J-WOO Studio',version:'5.4.0',main:'main.cjs',private:true},null,2)+'\n',{flag:'wx'});
  for(const name of ['main.cjs','policy.cjs','preload.cjs'])await cp(path.join(HERE,name),path.join(app,name),{force:false,errorOnExist:true});
  for(const name of parts)cmd('/usr/bin/ditto',[path.join(stage,name),path.join(payload,name)]);
  await cp(path.join(electronDist,'LICENSE'),path.join(resources,'Electron-LICENSE.txt'),{force:false,errorOnExist:true});
  // Electron identifies its stock executable name as a development runtime on macOS.
  // Rename the executable and bind Info.plist to it before signing the bundle.
  const macos=path.join(out,'Contents','MacOS');
  await rename(path.join(macos,'Electron'),path.join(macos,'J-WOO Studio'));
  const plist=path.join(out,'Contents','Info.plist');
  for(const [k,v] of [['CFBundleExecutable','J-WOO Studio'],['CFBundleIdentifier','com.jwoo.studio.desktop'],['CFBundleName','J-WOO Studio'],['CFBundleDisplayName','J-WOO Studio']])cmd('/usr/bin/plutil',['-replace',k,'-string',v,plist]);
  cmd('/usr/bin/plutil',['-lint',plist]);
  // Seal actual Mach-O files in the mixed runtime payload before sealing the app.
  for(const f of await scan(payload)){
   if(f.symlink)continue;
   const p=path.join(payload,f.path),kind=cmd('/usr/bin/file',['-b',p]).toString();
   if(kind.includes('Mach-O')){
    try{cmd('/usr/bin/codesign',['--verify','--strict',p]);}
    catch{cmd('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',p]);}
    cmd('/usr/bin/codesign',['--verify','--strict',p]);
   }
  }
  const manifest=await scan(payload);
  await writeFile(path.join(resources,'J-WOO-PACKAGE-MANIFEST.json'),JSON.stringify({format:1,platform:'darwin-'+process.arch,signature:'adhoc',notarized:false,nativeAcceptance:false,payloadFiles:manifest},null,2)+'\n',{flag:'wx'});
  cmd('/usr/bin/codesign',['--force','--deep','--sign','-','--timestamp=none',out]);
  cmd('/usr/bin/codesign',['--verify','--deep','--strict',out]);
  return {executable:path.join(out,'Contents','MacOS','J-WOO Studio'),files:manifest.length};
 }catch(e){await rm(out,{recursive:true,force:true,maxRetries:3,retryDelay:200});throw e;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==5)throw Error('Usage: node desktop/package-mac.mjs <engine-stage> <electron-dist> <new-output.app>');
 const result=await assembleMacStudio({stage:process.argv[2],electronDist:process.argv[3],out:process.argv[4]});
 console.log('JWOO_MAC_PACKAGE_ASSEMBLED files='+result.files+' signature=adhoc notarized=false nativeAcceptance=false');
}
