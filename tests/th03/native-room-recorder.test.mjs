import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {decodeReplay} from '../../ports/th03/web/native-replay.mjs';
import {openUserFiles} from '../../ports/th03/web/managed-storage.mjs';

const {IDBFactory} = createRequire(new URL('../../launcher/package.json',import.meta.url))('fake-indexeddb');

test('saved match ends at its reported result and a later save cannot change its input prefix', {timeout:5000}, async t=>{
  const saved = [];
  const done = Promise.withResolvers();
  globalThis.indexedDB = new IDBFactory();
  globalThis.postMessage = message => {
    if (message.error) done.reject(new Error(message.error));
    saved.push(message);
    if (saved.length === 2) done.resolve();
  };
  t.after(() => {
    delete globalThis.indexedDB;
    delete globalThis.postMessage;
    delete globalThis.onmessage;
  });
  await import('../../ports/th03/web/native-room-recorder.worker.mjs');
  const send = data => globalThis.onmessage({data});
  send({type:'append',rows:[[0,0],[1,1],[2,2],[3,3]]});
  send({type:'save',id:1,frames:4,native:Uint8Array.of(1),focus:true,match:{start:1,frames:2,winner:0,characters:[0,1]}});
  send({type:'append',rows:[[4,4],[5,5]]});
  send({type:'save',id:2,frames:6,native:Uint8Array.of(2),focus:true,match:{start:4,frames:1,winner:1,characters:[0,1]}});
  await done.promise;
  assert.deepEqual(saved.map(message => message.id), [1,2]);
  const store = await openUserFiles({multiplayer:true});
  t.after(() => store.close());
  const [first,second] = await Promise.all(saved.map(({path}) => decodeReplay(store.memory.get(path))));
  assert.deepEqual(first.rows,[[0,0],[1,1],[2,2]]);assert.deepEqual(second.rows,[[0,0],[1,1],[2,2],[3,3],[4,4]]);
  for(const replay of [first,second])assert.equal(replay.rows.length,replay.match.start+replay.match.frames);
});
