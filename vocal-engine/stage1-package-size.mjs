// Build-time only; no runtime user files, native libraries, licenses or model files.
import path from 'node:path';
import {readdir,lstat,open,mkdir,rename,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export async function compactEngine(work){
 const root=await realpath(work),engine=path.join(root,'stage','engine'),symbols=path.join(root,'debug-symbols');
 if(await realpath(engine)!==engine)throw Error('Unexpected engine staging path');
 const entries=await readdir(engine,{withFileTypes:true});
 let beforeBytes=0,releasedBytes=0,files=0;
 async function bytes(dir){
  let total=0;
  for(const e of await readdir(dir,{withFileTypes:true})){
   const p=path.join(dir,e.name);
   if(e.isDirectory())total+=await bytes(p);
   else if(e.isFile())total+=(await lstat(p)).size;
   else if(!e.isSymbolicLink())throw Error('Unsupported package entry');
  }
  return total;
 }
 beforeBytes=await bytes(engine);
 for(const e of entries){
  if(!e.isFile()||!e.name.toLowerCase().endsWith('.pdb'))continue;
  const stem=e.name.slice(0,-4);
  if(!entries.some(x=>x.isFile()&&(x.name===stem+'.dll'||x.name===stem+'.exe')))continue;
  const from=path.join(engine,e.name),s=await lstat(from);
  const h=await open(from,'r');const prefix=Buffer.alloc(4);let n;
  try{({bytesRead:n}=await h.read(prefix,0,4,0));}finally{await h.close();}
  // Portable PDB metadata signature. Unknown formats are preserved.
  if(n!==4||prefix.toString('ascii')!=='BSJB')continue;
  if(!files)await mkdir(symbols,{mode:0o700});
  await rename(from,path.join(symbols,e.name));releasedBytes+=s.size;files++;
 }
 const afterBytes=await bytes(engine);
 if(beforeBytes-afterBytes!==releasedBytes)throw Error('Package size accounting mismatch');
 return {beforeBytes,afterBytes,releasedBytes,files};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.env.CI!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.argv.length!==3)throw Error('Hosted CI staging only');
 console.log('JWOO_PACKAGE_SIZE '+JSON.stringify(await compactEngine(process.argv[2])));
}
