import {test, beforeEach} from 'vitest';
import assert from 'node:assert/strict';
import {IDBFactory, IDBKeyRange, IDBObjectStore} from 'fake-indexeddb';
import {installPackageFromAcquisition} from '../package/package-installer.mjs';
import {planPackageGeneration} from '../package/package-generation.mjs';
import {stagePendingPackageGeneration, putPendingPackageObject, commitPendingPackageGeneration,
  readCurrentPackageGeneration, readPackageObject, cancelPendingPackageGeneration} from '../package/package-store.mjs';
import {verifyPackageObject, reuseVerifiedPackageObjects, openPackageStore, PACKAGE_OBJECTS} from '../package/package-store.mjs';

beforeEach(() => {globalThis.indexedDB = new IDBFactory(); globalThis.IDBKeyRange = IDBKeyRange;});
const descriptor = revision => ({schema:'eagler-touhou/package/1',game:'th06',revision,
  runtimeRequirement:{protocol:'eagler-touhou/1',target:'th06',dataFile:'data'},
  files:{data:{source:'th06.data',target:'/th06.data',revision,bytes:1}},base:{files:['data']},components:{}});
const install = (revision, value, extra = {}) => installPackageFromAcquisition({descriptor:descriptor(revision),
  source:'local',reuseCurrent:false,desiredFileIds:['data'],acquire:async()=>new Uint8Array([value]),...extra});
async function currentBytes() {
  const current = await readCurrentPackageGeneration('th06');
  const object = await readPackageObject(current.generation.files.data.objectId);
  return {current, bytes:[...new Uint8Array(await object.blob.arrayBuffer())]};
}

test('a checked update waiting for another client staging cannot replace its newer import without Web Locks', async () => {
  const initial = await install('r1', 1);
  const foreign = planPackageGeneration({current:initial.generation,descriptor:descriptor('r3'),desiredFileIds:['data'],generationId:'foreign-r3'}).generation;
  const owner = {operationId:'foreign-import'};
  await stagePendingPackageGeneration(foreign,{...owner,source:'local'});
  let checked;
  const observed = new Promise(resolve=>{checked=resolve;});
  const older = install('r2',2,{reuseCurrent:true,expectedGenerationId:initial.generation.id,
    desiredFileIds:current=>{assert.equal(current.generation.id,initial.generation.id);checked();return ['data'];}})
    .then(result=>({result}),error=>({error}));
  await observed;
  await putPendingPackageObject('th06',foreign.id,'data',new Uint8Array([3]),owner);
  await commitPendingPackageGeneration('th06',foreign.id,owner);
  const outcome = await older;
  assert.match(outcome.error?.message ?? '', /Package changed before background update/);
  const {current,bytes} = await currentBytes();
  assert.equal(current.generation.id,foreign.id);
  assert.equal(current.installation.pendingGeneration,null);
  assert.deepEqual(bytes,[3]);
});

test('the durable commit compares the expected installation in its own transaction', async () => {
  const initial = await install('r1',1);
  const pending = planPackageGeneration({current:initial.generation,descriptor:descriptor('r2'),desiredFileIds:['data'],generationId:'conditional-r2'}).generation;
  const owner = {operationId:'conditional-update'};
  await stagePendingPackageGeneration(pending,{...owner,source:'remote'});
  await putPendingPackageObject('th06',pending.id,'data',new Uint8Array([2]),owner);
  await assert.rejects(commitPendingPackageGeneration('th06',pending.id,{...owner,expectedGenerationId:'superseded-r0'}),/Package changed before background update/);
  assert.equal((await readCurrentPackageGeneration('th06')).generation.id,initial.generation.id);
  await cancelPendingPackageGeneration('th06',{...owner,generationId:pending.id});
});

test('background object verification still reacquires damaged unchanged files', async () => {
  const initial = await install('r1', 1), verified = [], acquired = [];
  const result = await install('r1', 2, {source:'remote', reuseCurrent:true,
    verifyObject:async (...args) => {verified.push(args); return false;},
    acquire:async id => {acquired.push(id); return new Uint8Array([2]);}});
  assert.deepEqual(verified, [[initial.generation.files.data.objectId, 1, null]]);
  assert.deepEqual(acquired, ['data']);
  assert.notEqual(result.generation.files.data.objectId, initial.generation.files.data.objectId);
  assert.deepEqual((await currentBytes()).bytes, [2]);
});

test('canonical object verifier checks missing objects, size and content', async () => {
  const initial = await install('r1', 1), id = initial.generation.files.data.objectId;
  assert.equal(await verifyPackageObject(id, 1, null), true);
  assert.equal(await verifyPackageObject(id, 2, null), false);
  assert.equal(await verifyPackageObject(id, 1, '0'.repeat(64)), false);
  assert.equal(await verifyPackageObject('missing', 1, null), false);
});

test('locally encoded music without a predeclared hash persists and checks its computed digest', async () => {
  const initial = await install('r1', 1), id = initial.generation.files.data.objectId;
  const object = await readPackageObject(id);
  assert.match(object.sha256, /^[a-f0-9]{64}$/);
  const db = await openPackageStore();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PACKAGE_OBJECTS, 'readwrite');
      tx.objectStore(PACKAGE_OBJECTS).put({...object, data:new Uint8Array([9]).buffer, blob:undefined}, id);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  } finally {db.close();}
  assert.equal(await verifyPackageObject(id, 1, null), false, 'the next launch must reject damaged encoded bytes');
});

test('one progressive batch reuses checked identities without materializing the stored bytes', async () => {
  const initial = await install('r1', 1), id = initial.generation.files.data.objectId;
  const verifier = reuseVerifiedPackageObjects(initial.generation);
  const get = IDBObjectStore.prototype.get; let reads = 0;
  IDBObjectStore.prototype.get = function (...args) {if (this.name === PACKAGE_OBJECTS) reads++; return get.apply(this, args);};
  try {
    assert.equal(await verifier.verify(id, 1, null), true);
    assert.equal(await verifier.verify(id, 1, null), true);
    assert.equal(reads, 0, 'a key lookup must not clone DATA for every completed song');
    assert.equal(await verifier.verify(id, 2, null), false);
    assert.equal(reads, 1, 'a changed declaration requires full validation');
    const next = await install('r2', 2);
    const nextId = next.generation.files.data.objectId;
    verifier.remember(next.generation); reads = 0;
    assert.equal(await verifier.verify(nextId, 1, null), true);
    assert.equal(reads, 0, 'newly committed and verified objects join only this batch');
  } finally {IDBObjectStore.prototype.get = get;}
});

test('verified reuse still detects an evicted object and does not trust an unseen identity', async () => {
  const initial = await install('r1', 1), id = initial.generation.files.data.objectId;
  const verifier = reuseVerifiedPackageObjects(initial.generation);
  assert.equal(await verifier.verify('unseen', 1, null), false);
  const db = await openPackageStore();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PACKAGE_OBJECTS, 'readwrite'); tx.objectStore(PACKAGE_OBJECTS).delete(id);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  } finally {db.close();}
  assert.equal(await verifier.verify(id, 1, null), false);
});
