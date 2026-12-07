import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../desktop/policy.cjs';
const {SITE,ENGINE,isStudioNavigation,isEngineRequest,requestPolicy,authorizeHeaders}=policy;
const owner=42,req=(url,method='GET',resourceType='xhr',webContentsId=owner)=>({url,method,resourceType,webContentsId,requestHeaders:{authorization:'placeholder'}});
test('exact workspace origin and query, no navigation to remote or bridge',()=>{
 assert.ok(isStudioNavigation(SITE+'/?studio=desktop'));
 for(const s of [SITE,ENGINE+'/?studio=desktop','https://example.com/?studio=desktop','http://127.0.0.1:19474.evil/?studio=desktop',SITE+'/other?studio=desktop'])assert.equal(isStudioNavigation(s),false);
});
test('only owning window can request native endpoints',()=>{
 assert.ok(requestPolicy(req(ENGINE+'/render','POST'),owner));
 assert.ok(requestPolicy(req(ENGINE+'/render','OPTIONS'),owner));
 for(const r of [req(ENGINE+'/render','POST','xhr',99),req(ENGINE+'/render','GET'),req(ENGINE+'/pair','POST'),req(ENGINE+'/disconnect','POST'),req('https://example.com','GET'),req(ENGINE+'/health','GET','mainFrame'),req(SITE+'/','GET','subFrame')])assert.equal(requestPolicy(r,owner),false);
});
test('credential replaces placeholder only on allowed native request',()=>{
 const secret='a'.repeat(64);
 assert.deepEqual(authorizeHeaders(req(ENGINE+'/voices'),owner,secret),{Authorization:'Bearer '+secret});
 assert.equal(authorizeHeaders(req(ENGINE+'/pair','POST'),owner,secret),null);
 assert.equal(authorizeHeaders(req(ENGINE+'/render','OPTIONS'),owner,secret),null);
 assert.equal(authorizeHeaders(req(ENGINE+'/render','POST','xhr',99),owner,secret),null);
 assert.throws(()=>authorizeHeaders(req(ENGINE+'/voices'),owner,'invalid'));
});
test('local scripts and blob audio permitted without injecting engine key',()=>{
 assert.ok(requestPolicy(req(SITE+'/assets/app.js','GET','script'),owner));
 assert.ok(requestPolicy(req('blob:'+SITE+'/test','GET','media'),owner));
 assert.equal(authorizeHeaders(req(SITE+'/assets/app.js','GET','script'),owner,'b'.repeat(64)),null);
});
