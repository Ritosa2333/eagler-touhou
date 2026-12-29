import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {loadTemporarySave} from '../../common/browser/save-sync.mjs';

const {IDBFactory} = createRequire(new URL('../../launcher/package.json', import.meta.url))('fake-indexeddb');
const idbfs = {DB_STORE_NAME:'FILE_DATA'};
const file = byte => ({mode:0o100644, contents:Uint8Array.of(byte), timestamp:new Date()});
const snapshot = (indexedDB, namespace) => {
  const files = new Map();
  const filesystem = {
    mkdirTree() {},
    isFile:mode => (mode & 0o170000) === 0o100000,
    writeFile:(path, bytes) => files.set(path, bytes),
  };
  return {indexedDB, filesystem, namespace, idbfs, files};
};
async function seed(indexedDB, namespace, entries) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(namespace, 21);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(idbfs.DB_STORE_NAME);
      for (const [key, record] of entries) store.put(record, key);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

for (const [namespace, name] of [
  ['/savesth08-multiplayer', 'score.dat'],
  ['/savesth09mp', 'score.dat'],
  ['/savesth10-multiplayer', 'chs/scoreth10.dat'],
]) {
  test(namespace+' reads one snapshot and never registers a writable mount', async t => {
    const indexedDB = new IDBFactory(), path = namespace+'/'+name;
    const db = await seed(indexedDB, namespace, [
      [path, file(1)], [namespace+'/folder', {mode:0o40755}],
      [namespace+'/link', {mode:0o120777, link:'/other'}],
      [namespace+'-other/'+name, file(2)], ['/other/'+name, file(2)],
      ...['../', 'folder/../../', './', '/', 'bad\\', 'bad\0'].map(p => [namespace+'/'+p+name, file(3)]),
    ]);
    t.after(() => db.close());
    const transactions = [], original = db.constructor.prototype.transaction;
    t.mock.method(db.constructor.prototype, 'transaction', function(store, mode) {
      if (this !== db) transactions.push([this.name, mode]);
      return original.call(this, store, mode);
    });
    const page = snapshot(indexedDB, namespace);
    await loadTemporarySave(page);
    assert.deepEqual([...page.files], [[path, Uint8Array.of(1)]]);
    const tx = db.transaction(idbfs.DB_STORE_NAME, 'readwrite');
    tx.objectStore(idbfs.DB_STORE_NAME).put(file(4), path);
    await new Promise(resolve => { tx.oncomplete = resolve; });
    assert.equal(page.files.get(path)[0], 1);
    page.files.get(path)[0] = 7;
    const next = snapshot(indexedDB, namespace);
    await loadTemporarySave(next);
    assert.equal(next.files.get(path)[0], 4);
    assert.deepEqual(transactions, [[namespace, 'readonly'], [namespace, 'readonly']]);
  });
}

test('an empty profile needs no database or storage upgrade', async () => {
  const indexedDB = new IDBFactory(), page = snapshot(indexedDB, '/savesth10-multiplayer');
  await loadTemporarySave(page);
  assert.equal(page.files.size, 0);
  assert.deepEqual(await indexedDB.databases(), []);
});

test('a failed snapshot reports the read failure without falling back to persistence', async t => {
  const namespace = '/savesth09mp', indexedDB = new IDBFactory();
  const db = await seed(indexedDB, namespace, [[namespace+'/score.dat', file(1)]]);
  t.after(() => db.close());
  const page = snapshot(indexedDB, namespace);
  page.filesystem.writeFile = () => { throw Error('memory full'); };
  await assert.rejects(loadTemporarySave(page), /临时存档.*memory full/);
  await assert.rejects(loadTemporarySave({...page, indexedDB:{open(){ throw Error('denied'); }}}), /临时存档.*denied/);
  await assert.rejects(loadTemporarySave({...page, namespace:'/savesth09'}), /namespace/);
});
