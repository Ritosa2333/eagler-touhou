import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {captureNativeFiles,openUserFiles,persistNativeFiles} from '../web/managed-storage.mjs';
const require=createRequire(new URL('../../../launcher/package.json',import.meta.url));
test('native settings survive closing and reopening the solo store',async()=>{
 const {IDBFactory,IDBKeyRange}=require('fake-indexeddb');globalThis.indexedDB=new IDBFactory();globalThis.IDBKeyRange=IDBKeyRange;
 const first=await openUserFiles();await first.write('PODD.CFG',Uint8Array.of(1,2,3));await first.write('YUME.NEW.NEM',Uint8Array.of(9,8,7));first.close();
 const second=await openUserFiles();assert.deepEqual([...second.memory.get('PODD.CFG')],[1,2,3]);assert.deepEqual([...second.memory.get('YUME.NEW.NEM')],[9,8,7]);second.close();
});
test('native save snapshots every file before waiting for IndexedDB writes',async()=>{
 const files=new Map([['YUME.NEM',Uint8Array.of(1)],['YUME.NEW.NEM',Uint8Array.of(2)],['PODD.CFG',Uint8Array.of(3)]]),reads=[],writes=[];
 const fs={readFile(path){const name=path.slice('/user/'.length);reads.push(name);return files.get(name).slice();}};
 const store={memory:new Map(),async write(name,bytes){writes.push(name);await new Promise(resolve=>setTimeout(resolve,1));this.memory.set(name,bytes.slice());}};
 const snapshot=captureNativeFiles(fs,[...files.keys()],store.memory);assert.deepEqual(reads,[...files.keys()]);
 await persistNativeFiles(snapshot,store);assert.deepEqual(writes,[...files.keys()]);
});
