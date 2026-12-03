import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createSessionStore} from '../vocal-engine/session-store.mjs';
test('persistent revocable browser session, expiry, no plaintext token',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'jwoo-session-')),file=path.join(root,'browser-session.json');let now=100000;
 try{const a=await createSessionStore(file,{now:()=>now});const x=await a.issue();assert.ok(a.matches(x));assert.ok(!(await readFile(file,'utf8')).includes(x));const b=await createSessionStore(file,{now:()=>now});assert.ok(b.matches(x));const y=await b.issue();assert.ok(!b.matches(x));assert.ok(b.matches(y));assert.equal(await b.revoke(x),false);assert.equal(await b.revoke(y),true);const c=await createSessionStore(file,{now:()=>now});assert.ok(!c.matches(y));const z=await c.issue();now+=31*24*60*60*1000;assert.ok(!c.matches(z));console.log('PASS_STAGE4_SESSION_STORE persistent=true rotate=true revoke=true expiry=true hashOnly=true');}finally{await rm(root,{recursive:true,force:true});}
});
