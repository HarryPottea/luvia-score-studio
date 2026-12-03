import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {compactEngine} from '../vocal-engine/stage1-package-size.mjs';
test('stage 1 package compaction moves only identified portable PDB companions',async()=>{
 const work=await mkdtemp(path.join(tmpdir(),'jwoo-size-')),engine=path.join(work,'stage','engine');
 const entries={'App.dll':'runtime','App.pdb':'BSJBdebug-symbol','native.dylib':'native','Other.dll':'library','Other.pdb':'unknown format','Orphan.pdb':'BSJBunpaired','LICENSE':'license'};
 try{
  await mkdir(engine,{recursive:true});
  for(const [name,content] of Object.entries(entries))await writeFile(path.join(engine,name),content);
  const before=Object.values(entries).reduce((n,v)=>n+Buffer.byteLength(v),0),released=Buffer.byteLength(entries['App.pdb']);
  assert.deepEqual(await compactEngine(work),{beforeBytes:before,afterBytes:before-released,releasedBytes:released,files:1});
  assert.deepEqual((await readdir(engine)).sort(),Object.keys(entries).filter(n=>n!=='App.pdb').sort());
  for(const [name,content] of Object.entries(entries))assert.equal(await readFile(path.join(name==='App.pdb'?path.join(work,'debug-symbols'):engine,name),'utf8'),content);
  assert.deepEqual(await compactEngine(work),{beforeBytes:before-released,afterBytes:before-released,releasedBytes:0,files:0});
 }finally{await rm(work,{recursive:true,force:true});}
});
