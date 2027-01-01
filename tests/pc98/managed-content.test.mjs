import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import {relayGameplayPayload} from '../../services/relay/src/relay-flow-control.mjs';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {createUserFiles} from '../../common/families/pc98/user-files.mjs';
import {contentPack} from './content-pack.mjs';

const require = createRequire(new URL('../../launcher/package.json', import.meta.url));
const {IDBFactory, IDBKeyRange, IDBObjectStore} = require('fake-indexeddb');
const {build} = require('esbuild');

async function launcherModule(name) {
  const entry = fileURLToPath(new URL('../../launcher/' + name, import.meta.url));
  const {outputFiles} = await build({entryPoints:[entry], bundle:true, write:false, format:'esm', platform:'node'});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

const {createReplayStorageReader} = await launcherModule('app/services/replay-storage.ts');
const replay = await launcherModule('src/launcher/replay-files.mts');

for (const [game, save] of Object.entries({th01:'scores.dat', th03:'PODD.CFG', th04:'GENSOU.SCR'})) {
  const {ManagedContent, contentPath} = await import('../../ports/' + game + '/web/managed-data.mjs');
  const {openUserFiles, userPath} = await import('../../ports/' + game + '/web/managed-storage.mjs');

  test(game + ' validates DATA paths and offsets before use and checks integrity on first read', async () => {
    const bytes = Buffer.from('installed music');
    const path = 'bgm/test.ogg';
    const pack = options => contentPack(game, [path], bytes, options);
    for (const bad of ['../a','/a','a//b','a\\b','C:/a','a/./b','a?x']) assert.throws(() => contentPath(bad));
    await assert.rejects(ManagedContent.open(contentPack(game, ['../a'], bytes)));
    await assert.rejects(ManagedContent.open(pack({offset:1})));
    await assert.rejects(ManagedContent.open(Buffer.concat([pack(), Buffer.from([0])])));
    const corrupt = await ManagedContent.open(pack({body:Buffer.alloc(bytes.length)}));
    await assert.rejects(corrupt.fetch(path), /校验/);

    const installed = await ManagedContent.open(pack());
    assert.equal(await (await installed.fetch(path)).text(), 'installed music');
    assert.equal((await installed.fetch('missing.ogg')).status, 404);
    let network = 0;
    const environment = {location:{href:'https://local/game/' + game + '.html'}, fetch:async () => {
      ++network;
      return new Response('code');
    }};
    installed.install(environment, 'https://local/game/');
    const url = vm.runInNewContext('({href:"https://local/game/bgm/test.ogg"})');
    assert.equal(await (await environment.fetch(url)).text(), 'installed music');
    assert.equal((await environment.fetch('missing.hdi')).status, 404);
    assert.equal(network, 0);
    await environment.fetch('./solo.js');
    assert.equal(network, 1);
    await assert.rejects(environment.fetch(path, {method:'POST'}), /只读/);
    await assert.rejects(environment.fetch(path, {signal:AbortSignal.abort()}));
  });

  test(game + ' persists saves and exposes separate solo and room replays to the launcher', async t => {
    const indexedDB = globalThis.indexedDB = new IDBFactory();
    t.after(() => {delete globalThis.indexedDB;});
    const ext = '.' + game + 'r';
    const path = 'replay/recorded match (1)' + ext;
    for (const bad of ['../'+save,'replay/../escape'+ext,'replay/x.rep','GENSO.HI']) assert.throws(() => userPath(bad));
    let store = await openUserFiles();
    await store.write(save, Uint8Array.of(1,2,3));
    await store.write(path, Uint8Array.of(4,5));
    store.close();
    store = await openUserFiles();
    assert.deepEqual([...store.memory.get(save)], [1,2,3]);
    await store.remove(save);
    store.close();
    store = await openUserFiles();
    assert(!store.memory.has(save));
    store.close();

    assert(replay.replayImportAccept.includes(ext));
    assert.equal(replay.allocateReplayName(game, [], 'recorded match'+ext), 'recorded_match'+ext);
    assert.equal(replay.allocateReplayName('th6', [], 'recorded match'+ext), null);
    assert(!replay.isValidReplayName(game, 'x.rep'));
    assert(replay.isReplayFilePath('replay/x'+ext));
    const reader = createReplayStorageReader(() => ({indexedDB, keyRange:IDBKeyRange}));
    const records = await reader.read(game);
    assert.equal(records.length, 1);
    assert.equal(records[0].path, path);
    assert.deepEqual([...records[0].bytes], [4,5]);
    assert.deepEqual(await reader.read(game+'mp'), []);
    store = await openUserFiles({multiplayer:true});
    await store.write('replay/multiplayer'+ext, Uint8Array.of(7,8));
    store.close();
    assert.deepEqual([...(await reader.read(game+'mp'))[0].bytes], [7,8]);
    assert.deepEqual(await reader.read(game), records);
  });
}

test('PC-98 relay authenticates the sender without changing unrelated game payloads', () => {
  const payload = Buffer.from([0xe6,2,0x61]);
  for (const game of ['th01','th04']) {
    assert.deepEqual([...relayGameplayPayload(PRODUCT_GAMES[game].multiplayer, 1, payload)], [0xe6,1,...payload]);
  }
  assert.equal(relayGameplayPayload(PRODUCT_GAMES.th06.multiplayer, 1, payload), payload);
  assert.equal(replay.allocateReplayName('th075', [], 'replay000.rep'), 'replay000.rep');
});

// Model the existing IDBFS mounts used by the engine, independently of the IPC adapter.
async function idbfs(name, operation) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 21);
    open.onupgradeneeded = () => open.result.createObjectStore('FILE_DATA').createIndex('timestamp', 'timestamp');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('FILE_DATA', 'readwrite');
      const request = operation(tx.objectStore('FILE_DATA'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

test('PC-98 file commands preserve separate IDBFS mounts and reload existing engine files', async t => {
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {delete globalThis.indexedDB;});
  const {openUserFiles, manageFiles} = createUserFiles({
    validateReplay(bytes) { if (bytes[0] !== 7) throw Error('invalid replay'); },
    root:'/soew/save', replayRoot:'/soew/rep', saves:['soew-settings.json'], replayExtension:'.rep',
  });
  const record = n => ({mode:33188, timestamp:new Date(), contents:Uint8Array.of(n)});
  for (const multiplayer of [false, true]) {
    const root = '/soew/save' + (multiplayer ? 'mp' : '');
    const rep = '/soew/rep' + (multiplayer ? 'mp' : '');
    const first = multiplayer ? 2 : 1;
    await idbfs(root, files => files.put(record(first), root + '/soew-settings.json'));
    await idbfs(rep, files => files.put(record(first), rep + '/slot-00.rep'));
    const store = await openUserFiles({multiplayer});
    t.after(() => store.close());
    const memory = store.memory;
    const command = message => manageFiles(store, message);
    assert.deepEqual((await command({command:'list'})).files.map(f => f.path).sort(), ['replay/slot-00.rep','soew-settings.json']);
    for (const path of ['replay/slot-00.rep', root + '/replay/slot-00.rep', rep + '/slot-00.rep'])
      assert.deepEqual(await command({command:'read', path}), {bytes:[first]});
    const path = 'replay/new.REP';
    await assert.rejects(command({command:'write', path, bytes:[9]}), /invalid replay/);
    await command({command:'write', path, bytes:[7,first]});
    await assert.rejects(command({command:'write', path, bytes:[7]}), /已存在/);
    assert.deepEqual(await command({command:'read', path}), {bytes:[7,first]});
    await command({command:'write', path:'soew-settings.json', bytes:[3]});
    assert.deepEqual(await idbfs(root, files => files.getAllKeys()), [root + '/soew-settings.json']);
    assert.deepEqual(await idbfs(rep, files => files.getAllKeys()), [rep + '/new.REP',rep + '/slot-00.rep']);
    await idbfs(rep, files => files.put(record(4), rep + '/slot-00.rep'));
    await idbfs(root, files => files.put(record(5), root + '/replay/slot-01.rep'));
    await store.refresh();
    assert.equal(store.memory, memory);
    assert.equal(memory.get('replay/slot-00.rep')[0], 4);
    assert(!memory.has('replay/slot-01.rep'));
    await command({command:'remove', path});
    assert.deepEqual(await idbfs(rep, files => files.getAllKeys()), [rep + '/slot-00.rep']);
    await idbfs(rep, files => files.put(record(6), rep + '/new.REP'));
    await assert.rejects(command({command:'write', path, bytes:[7]}), /已存在/);
    assert(!memory.has(path));
    assert((await command({command:'list'})).files.some(file => file.path === path));
    assert.deepEqual(await command({command:'read', path}), {bytes:[6]});
  }
});

test('TH01 imports native-local tapes, rejects damage and preserves the previous file on retry', async t => {
  const {openUserFiles, manageFiles} = await import('../../ports/th01/web/managed-storage.mjs');
  const {encodeTape, VERSION} = await import('../../ports/th01/web/replay/tape.js');
  const {AUDITED_CORE} = await import('../../ports/th01/web/replay/native-state.js');
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {delete globalThis.indexedDB;});
  const store = await openUserFiles();
  t.after(() => store.close());
  const header = {version:VERSION, game:'01', adapter:'native-local/1', players:1, hostSlot:0, tickMs:440/24830*1000,
    identity:'a'.repeat(64), settings:{players:1}, opening:{core:AUDITED_CORE, version:'native-local/1'}};
  const rows = [{inputs:[{name:'th_init',args:[1,1,7,1]}], offlineMask:0, proof:'{}', hash:null}];
  const bytes = Array.from(new Uint8Array(await (await encodeTape({header, rows, end:{frame:1, reason:'exit'}})).arrayBuffer()));
  const path = 'replay/one.TH01R';
  const write = bytes => manageFiles(store, {command:'write', path, bytes});
  await assert.rejects(write(bytes.slice(0,-1)));
  assert(!store.memory.has(path));
  await write(bytes);
  await assert.rejects(write(bytes), /已存在/);
  await store.refresh();
  assert.deepEqual([...(await manageFiles(store, {command:'read', path})).bytes], bytes);
  await manageFiles(store, {command:'remove', path});
  await write(bytes);
});

test('TH03 replay imports reject stale duplicate names and preserve the worker recording', async t => {
  const {openUserFiles, manageFiles, writeRoomReplay} = await import('../../ports/th03/web/managed-storage.mjs');
  const {encodeReplay} = await import('../../ports/th03/web/native-replay.mjs');
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {delete globalThis.indexedDB;});
  const store = await openUserFiles({multiplayer:true});
  t.after(() => store.close());
  const path = 'replay/existing.th03r';
  const original = await encodeReplay([[0,0]], true, Uint8Array.of(1));
  await writeRoomReplay(path, original);
  const bytes = Array.from(await encodeReplay([[2,2]], true, Uint8Array.of(2)));
  await assert.rejects(manageFiles(store, {command:'write', path, bytes}), /已存在/);
  assert(!store.memory.has(path));
  assert.deepEqual((await manageFiles(store, {command:'list'})).files.map(file => file.path), [path]);
  assert.deepEqual(store.memory.get(path), original);
  await manageFiles(store, {command:'write', path:'replay/new.TH03R', bytes});
  assert.deepEqual(Array.from(store.memory.get('replay/new.TH03R')), bytes);
});

test('a PC-98 room waits for its own pending score writes before acknowledging sync', async t => {
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {delete globalThis.indexedDB;});
  const {openUserFiles, manageFiles} = await import('../../ports/th01/web/managed-storage.mjs');
  const room = await openUserFiles({multiplayer:true});
  const solo = await openUserFiles();
  t.after(() => Promise.all([room.close(), solo.close()]));
  await solo.write('scores.dat', [7]);
  await room.write('scores.dat', [8]);
  // The network worker publishes confirmed scores without waiting for each transaction.
  void room.write('scores.dat', [21]);
  const exits = [manageFiles(room, {command:'sync'}), manageFiles(room, {command:'sync'})];
  void room.write('scores.dat', [22]);
  assert.deepEqual(await Promise.all(exits), [{}, {}]);
  assert.deepEqual([...room.memory.get('scores.dat')], [22]);
  const next = await openUserFiles({multiplayer:true});
  t.after(() => next.close());
  assert.deepEqual([...next.memory.get('scores.dat')], [22]);
  await solo.refresh();
  assert.deepEqual([...solo.memory.get('scores.dat')], [7]);
});

test('the file cache follows overlapping refresh and save transactions and recovers after abort', async t => {
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {delete globalThis.indexedDB;});
  const {openUserFiles, manageFiles} = createUserFiles({root:'/saves', replayRoot:'/rep', saves:['score.dat'], replayExtension:'.rep'});
  const store = await openUserFiles();
  t.after(() => store.close());
  await store.write('score.dat', [1]);
  for (let i = 0; i < 10; ++i) await store.write('replay/' + i + '.rep', [i]);
  await Promise.all([store.refresh(), store.write('score.dat', [2])]);
  assert.equal(store.memory.get('score.dat')[0], 2);

  await assert.rejects(store.write('score.dat', -1), RangeError);
  const put = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function(...args) {
    const request = put.apply(this, args);
    this.transaction.abort();
    return request;
  }, {times:2});
  await assert.rejects(manageFiles(store, {command:'write', path:'score.dat', bytes:[3]}), /中断/);
  assert.deepEqual(await manageFiles(store, {command:'sync'}), {}, 'a rejected file command already reported its error');
  await assert.rejects(store.write('score.dat', [3]), /中断/);
  assert.equal(store.memory.get('score.dat')[0], 2);
  await store.write('replay/other.rep', [7]);
  const sync = request => manageFiles(store, {command:'sync', request});
  await assert.rejects(sync('exit'), /中断/);
  await assert.rejects(sync(), /中断/, 'a background sync cannot replay a failed save');
  assert.equal(store.memory.get('score.dat')[0], 2);
  await sync('retry');
  assert.equal(store.memory.get('score.dat')[0], 3);
  await store.write('score.dat', [4]);
  assert.deepEqual(await manageFiles(store, {command:'sync'}), {});
  await store.refresh();
  assert.equal(store.memory.get('score.dat')[0], 4);
});
