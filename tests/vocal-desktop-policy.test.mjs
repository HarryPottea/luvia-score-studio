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

test('deny foreign blob origins and active blob/data scripts',()=>{
 for(const r of [req('blob:https://example.com/foreign','GET','media'),req('blob:'+SITE+'/script','GET','script'),req('data:text/javascript,alert(1)','GET','script'),req('data:text/html,hello','GET','other')])assert.equal(requestPolicy(r,owner),false);
 assert.equal(requestPolicy(req('data:image/png;base64,AA','GET','image'),owner),true);
 assert.equal(requestPolicy(req('blob:'+SITE+'/download','GET','other'),owner),true);
});

test('experimental preview endpoints remain exact native window requests',()=>{
 for(const route of ['/preview/open','/preview/step','/preview/close']){
  assert.ok(requestPolicy(req(ENGINE+route,'POST'),owner));
  assert.equal(requestPolicy(req(ENGINE+route,'GET'),owner),false);
  assert.equal(requestPolicy(req(ENGINE+route,'POST','xhr',99),owner),false);
 }
 assert.equal(requestPolicy(req(ENGINE+'/preview/other','POST'),owner),false);
});

test('prepared preview is limited to explicit development and exact owning window method',()=>{
 const p=ENGINE+'/preview/prepare',key='c'.repeat(64);
 assert.equal(requestPolicy(req(p,'POST'),owner),false);
 assert.equal(authorizeHeaders(req(p,'POST'),owner,key),null);
 assert.equal(requestPolicy(req(p,'POST'),owner,true),true);
 assert.equal(requestPolicy(req(p,'GET'),owner,true),false);
 assert.equal(requestPolicy(req(p,'POST','xhr',99),owner,true),false);
 assert.deepEqual(authorizeHeaders(req(p,'POST'),owner,key,true),{Authorization:'Bearer '+key});
});
