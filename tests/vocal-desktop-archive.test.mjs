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

import {encodeArchiveCheckpoint,decodeArchiveCheckpoint} from '../src/vocal-desktop-archive.js';
import {encodePcm16} from '../src/vocal-workflow.js';
test('archive checkpoint hashes and exact WAV restoration, rejects corrupted data without replacement',async()=>{const rate=16000,frames=16000,source=encodePcm16({rate,channels:1,frames,sample:i=>.1*Math.sin(i/10)}),latest=encodePcm16({rate,channels:1,frames,sample:i=>.2*Math.sin(i/10)});const a=createDesktopAudioArchive();a.preserve({identity:'test',title:'fixture',bytes:source},{analysis:{tag:'fixture'},pitch:{output:{bytes:latest}},timing:null},{bytes:latest},true);const checkpoint=await encodeArchiveCheckpoint(a.list()),rows=await decodeArchiveCheckpoint(structuredClone(checkpoint));assert.deepEqual(rows[0].source,source);assert.deepEqual(rows[0].latest,latest);assert.deepEqual(rows[0].snapshot.pitch.output.bytes,latest);const b=createDesktopAudioArchive();b.restore(rows);assert.equal(b.size,1);assert.throws(()=>b.restore(rows));assert.deepEqual(b.list()[0].latest,latest);const corrupted=structuredClone(checkpoint);corrupted.assets[0][44]^=1;await assert.rejects(decodeArchiveCheckpoint(corrupted));await assert.rejects(decodeArchiveCheckpoint({...checkpoint,manifest:checkpoint.manifest+' '}));assert.equal(b.size,1);});
