import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {claimWriterConnection, createSaveMount, loadTemporarySave, roomSaveBackend, soloSaveBackend, watchWriterConnection} from '../../common/browser/save-sync.mjs';

const {IDBFactory,forceCloseDatabase} = createRequire(new URL('../../launcher/package.json', import.meta.url))('fake-indexeddb');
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

for (const [namespace, name, multiplayer = true] of [
  ['/savesth08-multiplayer', 'score.dat'],
  ['/savesth09mp', 'score.dat'],
  ['/savesth10-multiplayer', 'chs/scoreth10.dat'],
  ['/savesth11mp', 'replay/th11_ud0000.rpy'],
  ['/savesth15mp', 'replay/th15mp_74.rpy'],
  ['/savesth17mp', 'replay/th17mp_74.rpy'],
  ['/savesth11', 'scoreth11.dat', false],
  ['/savesth15', 'autosave/save0_2.dat', false],
  ['/savesth17', 'scoreth17.dat', false],
  ['/savesth20', 'jp/scoreth20.dat', false],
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
    await loadTemporarySave({...page, multiplayer});
    assert.deepEqual([...page.files], [[path, Uint8Array.of(1)]]);
    const tx = db.transaction(idbfs.DB_STORE_NAME, 'readwrite');
    tx.objectStore(idbfs.DB_STORE_NAME).put(file(4), path);
    await new Promise(resolve => { tx.oncomplete = resolve; });
    assert.equal(page.files.get(path)[0], 1);
    page.files.get(path)[0] = 7;
    const next = snapshot(indexedDB, namespace);
    await loadTemporarySave({...next, multiplayer});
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

test('a mounted save refuses to flush after losing its writer, even if another room now owns it', async () => {
  const owner = new AbortController(), calls = [];
  const original = {
    ...idbfs,
    getLocalSet(mount, done) {done(null, mount);},
    getRemoteSet(mount, done) {done(null, 'disk');},
    reconcile(source, target, done) {calls.push([source, target]); done(null);},
  };
  const host = {__eaglerRoomSaveSignalV1(game, epoch, guard) {
    assert.equal(guard, 'reconcile');
    return game === 'th10' && epoch === 7 ? owner.signal : null;
  }};
  const backend = roomSaveBackend(original, host, 'th10', 7);
  assert.equal(backend.DB_STORE_NAME, idbfs.DB_STORE_NAME);
  assert.equal(roomSaveBackend(original, {}, 'th10', 7), original, 'legacy single-owner launcher');
  assert.throws(() => roomSaveBackend(original, host, 'th10', 6), {name:'AbortError'});
  const sync = populate => new Promise((resolve, reject) =>
    backend.syncfs('slot', populate, error => error ? reject(error) : resolve()));
  await sync(true);
  await sync(false);
  owner.abort();
  host.__eaglerRoomSaveSignalV1 = () => new AbortController().signal;
  await assert.rejects(sync(false), {name:'AbortError'});
  assert.deepEqual(calls, [['disk', 'slot'], ['slot', 'disk']]);
});

for (const [mode, mountBackend, callback] of [
  ['room', roomSaveBackend, '__eaglerRoomSaveSignalV1'],
  ['solo', soloSaveBackend, '__eaglerSoloSaveSignalV1'],
]) test(mode + ': a pending IDBFS key scan cannot start reconciliation after its writer is lost', async () => {
  const owner = new AbortController(), writes = [];
  let finishScan;
  const original = {
    getLocalSet(mount, done) {done(null, 'stale files');},
    getRemoteSet(mount, done) {finishScan = done;},
    reconcile(source, target, done) {writes.push([source, target]); done(null);},
    syncfs(mount, populate, done) {
      this.getRemoteSet(mount, (_, remote) => this.reconcile('stale files', remote, done));
    },
  };
  const host = {[callback]: () => owner.signal};
  const backend = mountBackend(original, host, 'th10', 7);
  const pending = new Promise((resolve, reject) =>
    backend.syncfs('slot', false, error => error ? reject(error) : resolve()));
  owner.abort();
  host[callback] = () => new AbortController().signal;
  finishScan(null, 'new files');
  await assert.rejects(pending, {name:'AbortError'});
  assert.deepEqual(writes, []);
});

test('temporary solo and room documents keep snapshots across sync without attaching a writer', async t => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const indexedDB = new IDBFactory();
  Object.defineProperty(globalThis, 'indexedDB', {value: indexedDB, configurable: true});
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'indexedDB', saved);
    else delete globalThis.indexedDB;
  });
  const host = {
    __eaglerRoomSaveSignalV1: () => assert.fail('room writer requested'),
    __eaglerSoloSaveSignalV1: () => assert.fail('solo writer requested'),
  };
  for (const [game, multiplayer, paths] of [
    ['th20', false, ['jp/scoreth20.dat', 'chs/scoreth20.dat']],
    ['th15', true, ['replay/th15mp_74.rpy']],
  ]) {
    const namespace = '/saves'+game+(multiplayer?'mp':'');
    const keys = paths.map(p => namespace+'/'+p);
    const db = await seed(indexedDB, namespace, keys.map((p, i) => [p, file(i+1)]));
    t.after(() => db.close());
    const open = async () => {
      const page = snapshot(indexedDB, namespace);
      const query = new URLSearchParams('temporarySave=1');
      const storage = createSaveMount(() => ({FS:page.filesystem, IDBFS:idbfs}), {host,game,epoch:2,query});
      await storage.mount(namespace, multiplayer);
      return {storage, files:page.files};
    };
    const {storage, files} = await open();
    assert.deepEqual(storage.status, {temporarySave:true, temporarySaveVersion:1});
    assert.throws(() => storage.checkCommand('write'), /临时存档/);
    assert.throws(() => storage.checkCommand('remove'), /临时存档/);
    storage.checkCommand('read');
    for (const [i, key] of keys.entries()) {
      assert.equal(files.get(key)[0], i+1);
      files.get(key)[0] = 8;
    }
    await storage.sync(false);
    await storage.sync();
    const fresh = await open();
    for (const [i, key] of keys.entries()) {
      assert.equal(files.get(key)[0], 8);
      assert.equal(fresh.files.get(key)[0], i+1);
    }
  }
});

test('malformed temporary options and mismatched storage never fall back to a writable mount', async () => {
  for (const args of ['temporarySave', 'temporarySave=0', 'temporarySave=1&temporarySave=1','temporarySave=1&saveOwner=1']) {
    const storage = createSaveMount(() => assert.fail('opened module'), {query:new URLSearchParams(args)});
    await assert.rejects(storage.mount('/savesth11mp', true), /临时存档参数/);
  }
  await assert.rejects(loadTemporarySave({namespace:'/savesth11'}), /namespace/);
  await assert.rejects(loadTemporarySave({namespace:'/savesth17mp', multiplayer:false}), /namespace/);
  await assert.rejects(loadTemporarySave({namespace:'/savesth10', multiplayer:false}), /namespace/);
});

test('persistent mounts use the selected writer for initial loading and subsequent saves', async () => {
  for (const multiplayer of [false, true]) {
    const owner = new AbortController(), calls = [];
    const namespace = multiplayer ? '/savesth17mp' : '/savesth17';
    const host = {
      __eaglerRoomSaveSignalV1(game, epoch, guard) {calls.push(['room', game, epoch, guard]);return owner.signal;},
      __eaglerSoloSaveSignalV1(game, epoch) {calls.push(['solo', game, epoch]);return owner.signal;},
    };
    let backend;
    const FS = {
      mkdirTree() {},
      mount(value, _options, path) {backend=value;assert.equal(path, namespace);},
      syncfs(populate, done) {calls.push(populate);done();},
    };
    const storage = createSaveMount(() => ({FS, IDBFS:idbfs}), {host,game:'th17',epoch:3,query:new URLSearchParams('saveOwner=1')});
    await storage.mount(namespace, multiplayer);
    storage.checkCommand('write');
    await storage.sync(false);
    assert.deepEqual(calls, [multiplayer?['room', 'th17', 3, 'reconcile']:['solo', 'th17', 3], true, false]);
    owner.abort();
    backend.syncfs(namespace, false, error => assert.equal(error.name,'AbortError'));
  }
});

test('a marked owner cannot fall back to an independent writer when its host disappears or refuses', async () => {
  for (const multiplayer of [false,true]) {
    for (const args of ['saveOwner=1','saveOwner=0','saveOwner=1&saveOwner=1']) {
      for (const host of [{}, {__eaglerSoloSaveSignalV1:()=>null,__eaglerRoomSaveSignalV1:()=>null}]) {
        const FS = {mkdirTree(){},mount(){assert.fail('mounted without a grant');}};
        const storage = createSaveMount(() => ({FS,IDBFS:idbfs}), {host,game:'th15',epoch:3,query:new URLSearchParams(args)});
        await assert.rejects(storage.mount(multiplayer?'/savesth15mp':'/savesth15',multiplayer),
          args === 'saveOwner=1'?{name:'AbortError'}:/存档参数/);
      }
    }
  }
});

test('a two-second first database callback still lets an uncontended tab keep its save', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const requests = [];
  const pending = claimWriterConnection({open(name,version) {
    const request = {version,result:{version:version ?? 1,close(){}}};
    requests.push(request);
    return request;
  }},'eagler:solo-save:/savesth20',false);
  t.mock.timers.tick(2000);
  requests[0].onsuccess();
  assert.equal(requests[1]?.version,2);
  requests[1].onupgradeneeded();
  requests[1].onsuccess();
  assert.equal(await pending,requests[1].result);
});

test('a blocked writer returns immediately and a missing callback still times out', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const key = 'eagler:multiplayer-save:/savesth15mp';
  const request = {};
  const blocked = claimWriterConnection({open:()=>request},key,false);
  request.onblocked();
  assert.equal(await blocked,null);
  const frozen = claimWriterConnection({open:()=>({})},key,false);
  t.mock.timers.tick(5000);
  assert.equal(await frozen,null);
});

test('a third tab behind a blocked upgrade can hear a busy owner but cannot grant itself a write', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const key = 'eagler:solo-save:/savesth20';
  const channels = new Set();
  const before = Object.getOwnPropertyDescriptor(globalThis,'window');
  t.after(() => {
    if (before) Object.defineProperty(globalThis,'window',before);
    else delete globalThis.window;
  });
  globalThis.window = {BroadcastChannel:class {
    constructor(name) {this.name=name;channels.add(this);}
    postMessage(data) {
      for (const peer of channels) if (peer !== this && peer.name === this.name) peer.onmessage?.({data});
    }
    close() {channels.delete(this);}
  }};
  const db = {name:key,close(){}};
  const writer = watchWriterConnection(db);
  assert.equal(channels.size,0);
  db.onversionchange();
  const request = {transaction:{abort:t.mock.fn()}};
  const waiting = claimWriterConnection({open:()=>request},key,false);
  const other = {};
  const independent = claimWriterConnection({open:()=>other},key+'mp',false);
  t.mock.timers.tick(500);
  const state = promise => Promise.race([promise,Promise.resolve('pending')]);
  assert.equal(await state(waiting),null);
  assert.equal(await state(independent),'pending');
  request.onupgradeneeded();
  assert.equal(request.transaction.abort.mock.callCount(),1);
  writer.abort();
  other.onblocked();
  assert.equal(await independent,null);
  assert.equal(channels.size,0);
  const released = {result:{close(){}}};
  const fresh = claimWriterConnection({open:()=>released},key,false);
  t.mock.timers.tick(500);
  assert.equal(await state(fresh),'pending');
  released.onupgradeneeded();
  released.onsuccess();
  assert.equal(await fresh,released.result);
  assert.equal(channels.size,0);
});

test('new programs in a legacy tab hold the same coordination database until the tab closes', async t => {
  const factory = new IDBFactory();
  const before=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:factory});
  t.after(()=>{
    if(before)Object.defineProperty(globalThis,'indexedDB',before);
    else delete globalThis.indexedDB;
  });
  const connections = [];
  const open = factory.open.bind(factory);
  t.mock.method(factory,'open',(...args)=>{
    const request=open(...args);
    request.addEventListener('success',()=>connections.push(request.result));
    return request;
  });
  const host = {__eaglerSoloSaveSignalV1:()=>null,__eaglerRoomSaveSignalV1:()=>null};
  const openTab = async (game,multiplayer) => {
    let backend;
    const FS = {
      mkdirTree(){}, mount(value){backend=value;},
      syncfs(populate,done){assert.equal(populate,true);done();},
    };
    const storage = createSaveMount(() => ({FS,IDBFS:idbfs}), {host,game,epoch:1,query:new URLSearchParams()});
    await storage.mount('/saves'+game+(multiplayer?'mp':''),multiplayer);
    return backend;
  };
  for (const [game,multiplayer] of [['th20',false],['th15',true]]) {
    const backend=await openTab(game,multiplayer);
    const owner=connections.at(-1);
    assert.equal(owner.name,multiplayer?'eagler:multiplayer-save:/savesth15mp':'eagler:solo-save:/savesth20');
    assert.deepEqual([...owner.objectStoreNames],[]);
    await assert.rejects(openTab(game,multiplayer),/刷新/);
    const closed=new Promise(resolve=>owner.addEventListener('close',resolve,{once:true}));
    forceCloseDatabase(owner);
    await closed;
    backend.syncfs({},false,error=>assert.equal(error.name,'AbortError'));
    await openTab(game,multiplayer);
    connections.at(-1).close();
  }
  assert.deepEqual((await factory.databases()).map(db=>db.name).sort(),
    ['eagler:multiplayer-save:/savesth15mp','eagler:solo-save:/savesth20']);
});

test('solo migration uses only the current solo writer and supports a room-only launcher', () => {
  const original = {...idbfs}, owner = new AbortController();
  const host = {__eaglerRoomSaveSignalV1: () => assert.fail('a room cannot grant access to solo saves')};
  assert.equal(soloSaveBackend(original, host, 'th08', 10), original);
  host.__eaglerSoloSaveSignalV1 = (game, epoch) => game === 'th08' && epoch === 10 ? owner.signal : null;
  assert.throws(() => soloSaveBackend(original, host, 'th08', 9), {name:'AbortError'});
  assert.throws(() => soloSaveBackend(original, host, 'th09', 10), {name:'AbortError'});
  const backend = soloSaveBackend(original, host, 'th08', 10);
  assert.notEqual(backend, original);
  owner.abort();
  assert.throws(() => soloSaveBackend(original, host, 'th08', 10), {name:'AbortError'});
  backend.syncfs('slot', false, error => assert.equal(error.name, 'AbortError'));
});
