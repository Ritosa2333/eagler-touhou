import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {HostFiles} from '../../ports/th143/web/host-files.mjs';
import {ScenePreviewStore,decodeScenePreview,encodeScenePreview} from '../../ports/th143/web/scene-preview-store.mjs';

createRequire(new URL('../../launcher/package.json',import.meta.url))('fake-indexeddb/auto');
const image={width:288,height:336,rgba:new Uint8Array(288*336*4)};
for(let i=0;i<image.rgba.length;i+=4)image.rgba.set([i%251,89,37,255],i);

// Exercise the actual resource worker dispatcher without loading game data.
globalThis.self={postMessage(){}};
await import('../../ports/th143/web/resource-worker.mjs');
const resources={
 async request(type,name){
  assert.equal(type,'preview-encode');
  let response;
  self.postMessage=message=>response=message;
  await self.onmessage({data:{id:1,type,name}});
  assert.equal(response.error,undefined);
  return response.result;
 }
};

test('BST3 retains channel order, dimensions and the actual day/scene',()=>{
 const source=image.rgba.slice();
 const file=encodeScenePreview(image,9,9);
 assert.deepEqual(image.rgba,source);
 assert.deepEqual(decodeScenePreview(file,9,9),image);
 assert.throws(()=>decodeScenePreview(file,9,8),/Mismatched/);
 assert.throws(()=>decodeScenePreview(file.subarray(0,300),9,9),/Truncated/);
 assert.throws(()=>encodeScenePreview({...image,width:1},1,0),/pixels/);
 assert.throws(()=>encodeScenePreview(image,0,6));
});

test('capture survives re-open, import supersedes cache, delete stays deleted',async()=>{
 const files=new HostFiles();
 const first=new ScenePreviewStore(files,resources);
 await first.ready;
 const legacy={...image,captureSource:'ecl1004',rgba:new Uint8Array(image.rgba.length)};
 const tx=first.db.transaction('previews','readwrite');
 tx.objectStore('previews').put(legacy,'0-0');
 await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=()=>no(tx.error);});
 assert.deepEqual(await first.get(0,0),legacy);
 const written=first.save(0,0,image);
 assert.equal(first.peek(0,0),image);
 await first.sync();
 assert.deepEqual(decodeScenePreview(files.read('sc01_01.dat'),0,0),image);
 await written;
 first.db.close();files.db.close();

 const reopened=new HostFiles();
 const next=new ScenePreviewStore(reopened,resources);
 await next.preload({'01-01':[1,1,32,2],'01-02':[1,0,0,0]});
 assert.deepEqual(next.peek(0,0),image);
 assert.equal(next.peek(0,1),undefined);
 const original=reopened.read('sc01_01.dat');
 await assert.rejects(reopened.write('sc01_01.dat',original.subarray(0,300)),/Truncated/);
 assert.deepEqual(reopened.read('sc01_01.dat'),original);
 await reopened.write('sc01_01.dat',encodeScenePreview(legacy,0,0));
 await next.invalidate('sc01_01.dat');
 assert.deepEqual((await next.get(0,0)).rgba,legacy.rgba);
 await reopened.remove('sc01_01.dat');
 await next.invalidate('sc01_01.dat');
 assert.equal(await next.get(0,0),null);
 next.db.close();reopened.db.close();

 const last=new ScenePreviewStore(new HostFiles(),resources);
 assert.equal(await last.get(0,0),null);
 last.db.close();last.files.db.close();
});
