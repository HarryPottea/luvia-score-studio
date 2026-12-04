import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileSaver,safeSaveName,saveResultText,canChooseLocation} from '../src/file-save.js';
function fixture({cancel=false,fail='',corrupt=false,chosen='chosen.wav'}={}){
 let stored=new Blob(['prior']),pending=null,downloads=0,aborts=0,picks=0,writes=0,commits=0,revokes=0;
 const calls=[];
 const env={isSecureContext:true,showSaveFilePicker:async o=>{picks++;calls.push('picker');assert.equal(o.suggestedName,'곡-vocal.wav');if(cancel)throw new DOMException('cancel','AbortError');return {name:chosen,createWritable:async()=>({write:async b=>{writes++;if(fail==='write')throw Error('disk full');pending=b;},close:async()=>{commits++;if(fail==='close')throw Error('unknown close');stored=pending;},abort:async()=>{aborts++;pending=null;}}),getFile:async()=>{if(fail==='read')throw Error('permission');return corrupt?new Blob(['different']):stored;}};},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL:()=>revokes++},document:{createElement:()=>({click(){downloads++;},remove(){}}),body:{append(){}}},setTimeout:fn=>fn()};
 const stats=()=>({downloads,aborts,picks,writes,commits,revokes});
 return {env,stats,calls,stored:()=>stored};
}
const args=(produce=()=>new Uint8Array([1,2,3]))=>({title:'곡.musicxml',suffix:'vocal',kind:'wav',mode:'choose',produce});
test('safe portable names, reserved names, Unicode and extension',()=>{
 assert.equal(safeSaveName('곡.musicxml','wav','vocal'),'곡-vocal.wav');
 assert.equal(safeSaveName('CON','wav'),'_CON.wav');
 assert.equal(safeSaveName('..','json'),'J-WOO.json');
 assert.equal(safeSaveName('x/y:z\u0000','midi'),'x_y_z_.mid');
 assert.ok(new TextEncoder().encode(safeSaveName('🎵'.repeat(200),'wav','가'.repeat(200))).length<=220);
 assert.throws(()=>safeSaveName('x','__proto__'),/지원하지/);
});
test('picker precedes preparation, successful exact content readback',async()=>{
 const f=fixture(),s=createFileSaver(f.env);
 const r=await s.save(args(()=>{f.calls.push('produce');return new Uint8Array([1,2,3]);}));
 assert.deepEqual(f.calls,['picker','produce']);assert.equal(r.state,'saved');assert.deepEqual(new Uint8Array(await f.stored().arrayBuffer()),new Uint8Array([1,2,3]));assert.match(saveResultText(r),/내용 검증 완료/);
});
test('cancellation and unavailable picker never silently download',async()=>{
 const f=fixture({cancel:true}),s=createFileSaver(f.env);let produced=0;
 assert.equal((await s.save(args(()=>produced++))).state,'cancelled');assert.equal(produced,0);assert.equal(f.stats().downloads,0);
 f.env.isSecureContext=false;assert.equal(canChooseLocation(f.env),false);assert.equal((await s.save(args())).state,'failed');assert.equal(f.stats().downloads,0);
});
test('write failures abort; ambiguous close and corrupt readback are not success',async()=>{
 for(const [options,state] of [[{fail:'write'},'failed'],[{fail:'close'},'write-uncertain'],[{fail:'read'},'verification-failed'],[{corrupt:true},'verification-failed'],[{chosen:'wrong.txt'},'failed']]){
  const f=fixture(options),r=await createFileSaver(f.env).save(args());assert.equal(r.state,state);assert.equal(f.stats().downloads,0);
  if(options.fail==='write'){assert.equal(f.stats().aborts,1);assert.equal(await f.stored().text(),'prior');}
 }
});
test('stale async content and simultaneous duplicate requests blocked; download status is request only',async()=>{
 const f=fixture(),s=createFileSaver(f.env);let release,current=true;
 const p=s.save({...args(()=>new Promise(r=>release=r)),guard:()=>current});
 await new Promise(r=>setTimeout(r,0));assert.equal((await s.save(args())).state,'failed');
 current=false;release('old');assert.equal((await p).state,'failed');assert.equal(f.stats().writes,0);
 const r=await s.save({...args(),mode:'download'});assert.equal(r.state,'download-requested');assert.equal(f.stats().downloads,1);assert.equal(f.stats().revokes,1);assert.match(saveResultText(r),/다운로드 요청 완료/);
 assert.equal((await s.save({...args(()=>null),mode:'download'})).state,'failed');
});
