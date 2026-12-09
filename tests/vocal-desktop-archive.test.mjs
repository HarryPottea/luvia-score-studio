import test from 'node:test';
import assert from 'node:assert/strict';
import {createDesktopAudioArchive} from '../src/vocal-desktop-archive.js';
test('protected outputs are exact references, stale originals separate, no implicit eviction',()=>{
 const a=createDesktopAudioArchive(),source=new Uint8Array([1,2,3]),edited=new Uint8Array([4,5,6]),result={identity:'x',bytes:source},snapshot={history:[1]};
 const first=a.preserve(result,snapshot,{bytes:edited},true);assert.equal(a.size,1);assert.equal(first.source,source);assert.equal(first.latest,edited);assert.equal(first.snapshot,snapshot);assert.equal(a.canReplace(true),false);assert.equal(a.canReplace(false),true);
 const stale=a.preserve({identity:'y',bytes:source},null,null,false);assert.equal(stale.latest,null);a.preserve({identity:'z',bytes:source},null,{bytes:source},false);assert.equal(a.get(stale.id),null);assert.equal(a.get(first.id),first);
 const second=a.preserve(result,snapshot,null,true);assert.equal(second.latest,null);assert.equal(a.size,2);assert.equal(a.canReplace(false),false);assert.throws(()=>a.preserve(result,snapshot,{bytes:edited},true));assert.equal(a.get(first.id),first);assert.equal(a.get(second.id),second);
 assert.equal(a.release(first.id),true);assert.equal(a.size,1);assert.equal(a.get(second.id),second);
});
