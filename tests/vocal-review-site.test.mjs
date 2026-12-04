import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {startReviewSite,REVIEW_ORIGIN} from '../vocal-engine/review-site.mjs';
test('bundled review serves only loopback static assets, denies foreign host and traversal',async()=>{
 const work=await mkdtemp(path.join(tmpdir(),'jwoo-review-'));let site;
 try{
  const root=path.join(work,'site');await mkdir(path.join(root,'assets'),{recursive:true});
  await writeFile(path.join(root,'index.html'),'<title>J-WOO 5.2</title>');
  await writeFile(path.join(root,'assets','index.js'),'console.log("test");');
  await writeFile(path.join(work,'secret.txt'),'private outside root');
  site=await startReviewSite(root);
  const page=await fetch(REVIEW_ORIGIN+'/');assert.equal(page.status,200);assert.equal(await page.text(),'<title>J-WOO 5.2</title>');assert.equal(page.headers.get('cache-control'),'no-store');assert.equal(page.headers.get('x-frame-options'),'DENY');
  const head=await fetch(REVIEW_ORIGIN+'/assets/index.js',{method:'HEAD'});assert.equal(head.status,200);assert.match(head.headers.get('content-type'),/javascript/);assert.equal(await head.text(),'');
  for(const url of ['/%2e%2e%2fsecret.txt','/assets','/%5csecret.txt','/%00','/missing'])assert.equal((await fetch(REVIEW_ORIGIN+url)).status,404);
  assert.equal((await fetch(REVIEW_ORIGIN+'/',{method:'POST'})).status,403);
  const forbidden=await new Promise((resolve,reject)=>{const q=http.request(REVIEW_ORIGIN+'/',{headers:{Host:'untrusted.invalid'}},r=>{r.resume();resolve(r.statusCode);});q.on('error',reject);q.end();});assert.equal(forbidden,403);
  await assert.rejects(startReviewSite(root),/EADDRINUSE/);
 }finally{await site?.close();await rm(work,{recursive:true,force:true});}
});
