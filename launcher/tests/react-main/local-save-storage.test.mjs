import assert from 'node:assert/strict';
import {test} from 'vitest';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import {collectLocalSaveFiles, readLocalSaveFiles, readLocalManagedFiles} from '../../app/services/local-save-storage';
import {windowsScoreFile} from '../fixtures/windows-score-file.mjs';
import {parseWindowsClearRecords, readWindowsClearRecords} from '../../app/services/windows-clear-records';
import {createReplayStorageReader} from '../../app/services/replay-storage';
import {profileFixture} from '../../../tests/storage/th128/native-score/score-fixture.mjs';

test('the shared cold file list and save reader expose the native th128 score without booting Runtime',async()=>{
  const factory=new IDBFactory(),profile=profileFixture();
  const sha256=Buffer.from(await crypto.subtle.digest('SHA-256',profile)).toString('hex');
  await new Promise((resolve,reject)=>{
    const request=factory.open('th128-owned-native-title-records-v1',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('records');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('records','readwrite');
      tx.objectStore('records').put({schema:'th128-owned-native-title-record/1',revision:1,provenance:'ordinary-native-postrun',tainted:false,profile,sha256},'native-profile');
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
  const rows=await readLocalManagedFiles('th128','ja',factory);
  assert.equal(rows.length,1);assert.equal(rows[0].path,'scoreth128.dat');assert.ok(rows[0].size>24);
  const [file]=await readLocalSaveFiles('th128',['scoreth128.dat'],'ja',factory);
  assert.equal(file.name,rows[0].path);assert.equal(file.size,rows[0].size);
  assert.equal(await file.slice(0,4).text(),'T821');
});

function seededDb(factory, name, entries, version = 21, storeName = 'FILE_DATA', keyRoot = name) {
  return new Promise((resolveDb, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      for (const [path, contents] of entries) {
        store.put({contents, mode: 0o100666, timestamp: 1}, `${keyRoot}/${path}`);
      }
      transaction.oncomplete = () => { database.close(); resolveDb(); };
      transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}

function signedBytes(bytes) {
  const backing = new ArrayBuffer(bytes.length + 9);
  new Uint8Array(backing, 4, bytes.length).set(bytes);
  return new Int8Array(backing, 4, bytes.length);
}

function fileBytes(file) { return file.arrayBuffer().then(buffer => new Uint8Array(buffer)); }
function countingFactory(factory) {
  let opens = 0;
  return {factory: new Proxy(factory, {get(target, key) {
    if (key === 'open') return (...args) => { opens++; return target.open(...args); };
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  }}), opened: () => opens};
}

test('TH02 maps native flat .rep mounts to replay/ without moving scores or mixing modes', async () => {
  const factory = new IDBFactory();
  const reader = createReplayStorageReader(() => ({indexedDB: factory, keyRange: IDBKeyRange}));
  const path = 'replay/match.rep', score = 'soew-native-scores.dat';
  const modes = [['th02', '', 1], ['th02mp', 'mp', 2]];
  for (const [, suffix, n] of modes) {
    await seededDb(factory, '/soew/save' + suffix, [[score, Uint8Array.of(n)], [path, Uint8Array.of(88)]]);
  }
  assert.deepEqual(await reader.read('th02'), []);
  assert.equal((await factory.databases()).length, 2);
  for (const [, suffix, n] of modes) {
    await seededDb(factory, '/soew/rep' + suffix, [
      ['match.rep', signedBytes([n, 255])], [path, Uint8Array.of(99)], [score, Uint8Array.of(0)],
    ]);
    await seededDb(factory, '/savesth075' + suffix, [[path, Uint8Array.of(n + 10)]]);
  }
  for (const [product, suffix, n] of modes) {
    for (const selection of [{}, {directory: 'replay'}, {path}]) {
      const rows = await reader.read(product, selection);
      assert.deepEqual(rows.map(file => [file.path, ...file.bytes]), [[path, n, 255]]);
      const [other] = await reader.read('th075' + suffix, selection);
      assert.deepEqual([...other.bytes], [n + 10]);
    }
    await assert.rejects(reader.read(product, {path: 'replay/replay/match.rep'}));
    await assert.rejects(reader.read(product, {directory: 'replay/..'}));
    assert.deepEqual(await readLocalManagedFiles(product, 'ja', factory), [{path: score, size: 1}]);
    const [saved] = await readLocalSaveFiles(product, [score], 'ja', factory);
    assert.deepEqual([...await fileBytes(saved)], [n]);
  }
});

test('missing databases stay absent; old and unknown schemas are rejected', async () => {
  const factory = new IDBFactory();
  assert.deepEqual(await readLocalSaveFiles('th06', ['score.dat'], 'ja', factory), []);
  assert.deepEqual(await factory.databases(), []);

  await seededDb(factory, '/savesth06', [], 20);
  await assert.rejects(readLocalSaveFiles('th06', ['score.dat'], 'ja', factory), /无法识别本地存储版本/);
  assert.equal((await factory.databases()).find(db => db.name === '/savesth06').version, 20);

  await seededDb(factory, '/savesth07', [], 21, 'NOT_FILE_DATA');
  await assert.rejects(readLocalSaveFiles('th07', ['score.dat'], 'ja', factory), /无法识别本地存储版本/);

  await seededDb(factory, '/savesth08', [], 22);
  await assert.rejects(readLocalSaveFiles('th08', ['score.dat'], 'ja', factory), /无法识别本地存储版本/);
  assert.equal((await factory.databases()).find(db => db.name === '/savesth08').version, 22);
});

test('file management reads names and selected bytes directly from the correct IDBFS root',async()=>{
  const factory=new IDBFactory();
  assert.deepEqual(await readLocalManagedFiles('th07','ja',factory),[]);
  assert.deepEqual(await factory.databases(),[]);
  await seededDb(factory,'/savesth07',[['score.dat',Uint8Array.of(1,2)],['th07.cfg',signedBytes([255,3])],['replay/th07_01.rpy',Uint8Array.of(9)]]);
  const files=await readLocalManagedFiles('th07','ja',factory);
  assert.deepEqual(files.map(file=>file.path).sort(),['score.dat','th07.cfg']);
  assert.ok(files.every(file=>file.bytes===undefined));
  const selected=await readLocalManagedFiles('th07','ja',factory,'th07.cfg');
  assert.deepEqual([...selected[0].bytes],[255,3]);
  await assert.rejects(readLocalManagedFiles('th07','ja',factory,'../score.dat'));
  assert.deepEqual(await readLocalManagedFiles('th07mp','ja',factory),[]);
});

test('save names reject traversal and duplicates before opening IndexedDB', async () => {
  const factory = countingFactory(new IDBFactory());
  for (const names of [
    ['../score.dat'], ['/score.dat'], ['a/../b'], ['a//b'], ['a\\b'], [''],
    ['score.dat', 'score.dat'], Array.from({length: 13}, (_, i) => `f${i}.dat`), ['x'.repeat(129)],
  ]) {
    await assert.rejects(readLocalSaveFiles('th06', names, 'ja', factory.factory));
  }
  assert.equal(factory.opened(), 0);
});

test('signed IDBFS bytes preserve the exact typed-array slice; optional files can be missing', async () => {
  const factory = new IDBFactory();
  await seededDb(factory, '/savesth06', [
    ['score.dat', signedBytes(new Uint8Array([0, 127, 128, 255]))],
    ['score06.dat', signedBytes(new Uint8Array([22, 33]))],
  ]);
  const files = await readLocalSaveFiles('th06', ['score.dat', 'score06.dat', 'spell_capture.dat'], 'ja', factory);
  assert.deepEqual(files.map(file => file.name), ['score.dat', 'score06.dat']);
  assert.deepEqual([...await fileBytes(files[0])], [0, 127, 128, 255]);
  assert.deepEqual([...await fileBytes(files[1])], [22, 33]);
});

test('per-file and aggregate byte limits accept 4/8 MiB and reject overflow', async () => {
  const exact = new IDBFactory();
  const four = new Uint8Array(4 * 1024 * 1024);
  await seededDb(exact, '/savesth06', [['score.dat', four], ['score06.dat', four]]);
  const accepted = await readLocalSaveFiles('th06', ['score.dat', 'score06.dat'], 'ja', exact);
  assert.equal(accepted.length, 2);
  assert.equal(accepted.reduce((sum, file) => sum + file.size, 0), 8 * 1024 * 1024);

  const fileTooLarge = new IDBFactory();
  await seededDb(fileTooLarge, '/savesth06', [['score.dat', new Uint8Array(4 * 1024 * 1024 + 1)]]);
  await assert.rejects(readLocalSaveFiles('th06', ['score.dat'], 'ja', fileTooLarge), /upload limit/);

  const totalTooLarge = new IDBFactory();
  const three = new Uint8Array(3 * 1024 * 1024);
  await seededDb(totalTooLarge, '/savesth06', [['a.dat', three], ['b.dat', three], ['c.dat', three]]);
  await assert.rejects(readLocalSaveFiles('th06', ['a.dat', 'b.dat', 'c.dat'], 'ja', totalTooLarge), /upload limit/);
});

test('TH10 reads the game score in the selected directory and retains the requested cloud label', async () => {
  const factory = new IDBFactory();
  await seededDb(factory, '/savesth10', [
    ['jp/scoreth10.dat', new Uint8Array([10])], ['jp/scoreth10c.dat', new Uint8Array([11])],
    ['chs/scoreth10.dat', new Uint8Array([20])], ['chs/scoreth10c.dat', new Uint8Array([21])],
  ]);
  const jp = await readLocalSaveFiles('th10', ['scoreth10.dat', 'scoreth10c.dat'], 'ja', factory);
  const chs = await readLocalSaveFiles('th10', ['scoreth10.dat', 'scoreth10c.dat'], 'lang_zh-hans', factory);
  assert.deepEqual(jp.map(file => file.name), ['scoreth10.dat']);
  assert.deepEqual([...await fileBytes(jp[0])], [10]);
  assert.deepEqual(chs.map(file => file.name), ['scoreth10c.dat']);
  assert.deepEqual([...await fileBytes(chs[0])], [20]);

  const fallback = new IDBFactory();
  await seededDb(fallback, '/savesth10', [['chs/scoreth10.dat', new Uint8Array([30])]]);
  const onlyAvailable = await readLocalSaveFiles('th10', ['scoreth10.dat', 'scoreth10c.dat'], 'lang_zh-hans', fallback);
  assert.deepEqual(onlyAvailable.map(file => file.name), ['scoreth10c.dat']);
  assert.deepEqual([...await fileBytes(onlyAvailable[0])], [30]);
  const plain = await readLocalSaveFiles('th10', ['scoreth10.dat'], 'lang_zh-hans', fallback);
  assert.deepEqual(plain.map(file => file.name), ['scoreth10.dat']);
  assert.deepEqual([...await fileBytes(plain[0])], [30]);
});

for (const product of ['th10','th10mp']) test(product + ' never reads the legacy c file for play or preview', async () => {
  const indexedDB = new IDBFactory(), mp = product === 'th10mp';
  const names = ['scoreth10c.dat','scoreth10.dat','th10.cfg'], language = 'lang_zh-hans';
  await seededDb(indexedDB, mp ? '/savesth10-multiplayer' : '/savesth10', [
    ['chs/scoreth10c.dat', new Uint8Array([99])], ['chs/th10.cfg', new Uint8Array([12])],
  ]);
  const pending = await readLocalSaveFiles(product, names, language, indexedDB);
  assert.deepEqual(pending.map(file => file.name), ['th10.cfg']);
  const [legacy] = await readLocalManagedFiles(product, language, indexedDB, 'scoreth10c.dat');
  assert.deepEqual([...legacy.bytes], [99], 'explicit management still sees the original');
  const order = [];
  const runtime = runtimeFor({game:'th10', saveLanguage:language, variant:mp?'multiplayer':'normal', session:async (_game, operation) =>
    operation({sync:async () => order.push('sync'), send:async (_type, {path}) => {
      order.push(path);
      return {bytes:[path === 'scoreth10.dat' ? 21 : 12]};
    }})});
  const files = await collectLocalSaveFiles({product, names, language, indexedDB, runtime});
  assert.deepEqual(order, ['sync','scoreth10.dat','th10.cfg']);
  assert.deepEqual(files.map(file => file.name), ['scoreth10c.dat','th10.cfg']);
  assert.deepEqual([...await fileBytes(files[0])], [21]);
});

test('normal and multiplayer saves use separate stores; TH12 MP uses its own DB with shared root policy', async () => {
  const factory = new IDBFactory();
  await seededDb(factory, '/savesth06', [['score.dat', new Uint8Array([6])]]);
  await seededDb(factory, '/savesth06-multiplayer', [['score.dat', new Uint8Array([60])]]);
  assert.deepEqual([...await fileBytes((await readLocalSaveFiles('th06', ['score.dat'], 'ja', factory))[0])], [6]);
  assert.deepEqual([...await fileBytes((await readLocalSaveFiles('th06mp', ['score.dat'], 'ja', factory))[0])], [60]);

  await seededDb(factory, '/savesth12', [['scoreth12.dat', new Uint8Array([12])]]);
  await seededDb(factory, '/savesth12mp', [['scoreth12.dat', new Uint8Array([120])]], 21, 'FILE_DATA', '/savesth12');
  assert.deepEqual([...await fileBytes((await readLocalSaveFiles('th12', ['scoreth12.dat'], 'ja', factory))[0])], [12]);
  assert.deepEqual([...await fileBytes((await readLocalSaveFiles('th12mp', ['scoreth12.dat'], 'ja', factory))[0])], [120]);
});

test('test features read saves from the shared IDBFS database', async () => {
  const factory = new IDBFactory();
  await seededDb(factory, '/savesth06', [['score.dat', new Uint8Array([6])]]);
  assert.deepEqual([...await fileBytes((await readLocalSaveFiles('th06', ['score.dat'], 'ja', factory))[0])], [6]);
  const collected = await collectLocalSaveFiles({
    product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory, runtime: null,
  });
  assert.deepEqual([...await fileBytes(collected[0])], [6]);
  assert.deepEqual((await factory.databases()).map(database => database.name), ['/savesth06']);
});

function runtimeFor({game = 'th06', variant = 'normal', epoch = 7, saveLanguage, session} = {}) {
  return {
    getSnapshot: () => ({ready: true, game, runtimeVariant: variant, epoch, saveLanguage}),
    withFileSession: async (receivedGame, operation, options) => session(receivedGame, operation, options),
  };
}

for (const game of ['th10','th16','th20']) test(game + ' never syncs a file session mounted in the other language during review', async () => {
  const indexedDB = new IDBFactory(), name = 'score' + game + '.dat';
  await seededDb(indexedDB, '/saves' + game, [
    ['jp/' + name, Uint8Array.of(22)], ['chs/' + name, Uint8Array.of(33)],
  ]);
  const runtime = runtimeFor({game, saveLanguage:'ja', session:() => assert.fail('wrong save directory')});
  const files = await collectLocalSaveFiles({product:game, names:[name], language:'lang_zh-hans', indexedDB, runtime});
  assert.deepEqual([...await fileBytes(files[0])], [33]);
});

test('a matching ready runtime is synced first, read-only, and receives unsigned bytes', async () => {
  const factory = countingFactory(new IDBFactory()), order = [];
  const runtime = runtimeFor({session: async (game, operation, options) => {
    assert.equal(game, 'th06');
    assert.deepEqual(options, {readOnly: true, runtimeVariant: 'normal', epoch: 7});
    return operation({
      sync: async () => {order.push('sync');},
      send: async (_type, {path}) => {order.push(path); return {bytes: [0, 127, 128, 255]};},
    });
  }});
  const files = await collectLocalSaveFiles({product: 'th06', names: ['score.dat', 'score06.dat'], language: 'ja', indexedDB: factory.factory, runtime});
  assert.deepEqual(order, ['sync', 'score.dat', 'score06.dat']);
  assert.deepEqual([...await fileBytes(files[0])], [0, 127, 128, 255]);
  assert.equal(factory.opened(), 1,'metadata is read after syncing, while bytes remain owned by the Runtime');
  assert.equal(files[0].lastModified,0,'an unknown modification date does not become today');
});

test('runtime sync errors, non-missing read errors, and epoch supersession never fall back to stale IDBFS', async () => {
  const indexedDB = new IDBFactory();
  await seededDb(indexedDB, '/savesth06', [['score.dat', new Uint8Array([99])]]);
  const factory = countingFactory(indexedDB);

  const syncFailure = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {throw new Error('sync failed');}, send: async () => ({bytes: [1]}),
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: syncFailure}), /sync failed/);
  assert.equal(factory.opened(), 0);

  const readFailure = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async () => {throw Object.assign(new Error('permission denied'), {errno: 13});},
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: readFailure}), /permission denied/);
  assert.equal(factory.opened(), 0);

  const changedGeneration = runtimeFor({session: async (_game, _operation, options) => {
    assert.equal(options.epoch, 7);
    throw new Error('runtime generation changed');
  }});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: changedGeneration}), /generation changed/);
  assert.equal(factory.opened(), 0);

  const supersededDuringSync = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {throw new Error('runtime epoch changed during sync');}, send: async () => ({bytes: [1]}),
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: supersededDuringSync}), /epoch changed/);
  assert.equal(factory.opened(), 0);
});

test('runtime skips only errno 44 and applies the same per-file/aggregate limits', async () => {
  const factory = countingFactory(new IDBFactory());
  const missingOptional = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async (_type, {path}) => {
      if (path === 'score06.dat') throw Object.assign(new Error('missing'), {errno: 44});
      return {bytes: [5]};
    },
  })});
  const files = await collectLocalSaveFiles({product: 'th06', names: ['score.dat', 'score06.dat'], language: 'ja', indexedDB: factory.factory, runtime: missingOptional});
  assert.deepEqual(files.map(file => file.name), ['score.dat']);
  assert.equal(factory.opened(), 1);

  const tooLarge = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async () => ({bytes: Array(4 * 1024 * 1024 + 1).fill(1)}),
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: tooLarge}), /Invalid Runtime save contents/);
  assert.equal(factory.opened(), 1);

  const sparse = new Array(2);
  sparse[1] = 7;
  const sparseBytes = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async () => ({bytes: sparse}),
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['score.dat'], language: 'ja', indexedDB: factory.factory, runtime: sparseBytes}), /Invalid Runtime save contents/);
  assert.equal(factory.opened(), 1);

  const four = new Array(4 * 1024 * 1024).fill(1);
  const exactLimit = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async () => ({bytes: four}),
  })});
  const exactFiles = await collectLocalSaveFiles({product: 'th06', names: ['a.dat', 'b.dat'], language: 'ja', indexedDB: factory.factory, runtime: exactLimit});
  assert.equal(exactFiles.length, 2);
  assert.equal(exactFiles.reduce((sum, file) => sum + file.size, 0), 8 * 1024 * 1024);
  assert.equal(factory.opened(), 2);

  const three = new Array(3 * 1024 * 1024).fill(1);
  const aggregateOverflow = runtimeFor({session: async (_game, operation) => operation({
    sync: async () => {}, send: async () => ({bytes: three}),
  })});
  await assert.rejects(collectLocalSaveFiles({product: 'th06', names: ['a.dat', 'b.dat', 'c.dat'], language: 'ja', indexedDB: factory.factory, runtime: aggregateOverflow}), /upload limit/);
  assert.equal(factory.opened(), 2);
});

test('ReplayStorageReader still shares the same safe IDBFS reader', async () => {
  const factory = new IDBFactory();
  const reader = createReplayStorageReader(() => ({indexedDB: factory, keyRange: IDBKeyRange}));
  assert.deepEqual(await reader.read('th09'), []);
  assert.deepEqual(await factory.databases(), []);
  await seededDb(factory, '/savesth09mp', [
    ['replay/th9_ud0000.rpy', signedBytes(new Uint8Array([128, 255, 84, 57]))],
    ['score.dat', new Uint8Array([9])],
  ]);
  const rows = await reader.read('th09mp');
  assert.equal(rows.length, 1);
  assert.deepEqual([...rows[0].bytes], [128, 255, 84, 57]);
  await assert.rejects(reader.read('th09mp', {path: 'replay/../../score.dat'}));
});

test('committed save dates survive file collection',async()=>{
 const factory=new IDBFactory();await seededDb(factory,'/savesth06',[['score.dat',new Uint8Array([7])]]);
 const [file]=await readLocalSaveFiles('th06',['score.dat'],'ja',factory);assert.equal(file.lastModified,1);
});

for (const game of ['th16', 'th17']) test(`${game} native score records are read from the single-player save directory`, async () => {
  const factory = new IDBFactory(), bytes = windowsScoreFile(game), name = 'score' + game + '.dat';
  assert.equal(await readWindowsClearRecords(game, 'ja', factory), null);
  await seededDb(factory, '/saves' + game + 'mp', [[name, bytes]]);
  assert.equal(await readWindowsClearRecords(game, 'ja', factory), null);
  const path = game === 'th16' ? 'chs/' + name : name;
  await seededDb(factory, '/saves' + game, [[path, signedBytes(bytes)]]);
  if (game === 'th16') assert.equal(await readWindowsClearRecords(game, 'ja', factory), null);
  const data = await readWindowsClearRecords(game, 'lang_zh-hans', factory);
  assert.equal(data.playCount, 3);
  assert.equal(data.playtimeSeconds, 3600.25);
  assert.equal(data.progress.length, game === 'th16' ? 20 : 45);
  const shot = game === 'th16' ? null : 1;
  const rows = data.progress.filter(item => item.character === 2 && item.shot === shot);
  const cleared = rows.find(item => item.difficulty === (game === 'th16' ? 'normal' : 'lunatic'));
  assert.deepEqual([cleared.clearCount, cleared.cleared, cleared.oneCreditClear, cleared.bestScore], [2, true, false, 421002]);
  assert.equal(rows.find(item => item.difficulty === 'extra').oneCreditClear, true);
  assert.equal(rows.find(item => item.difficulty === 'easy').playCount, null);
  assert.equal(rows.find(item => item.difficulty === 'easy').bestScore, null);
  assert.equal(rows.find(item => item.difficulty === 'hard').playCount, 0);
  assert.throws(() => parseWindowsClearRecords(game === 'th16' ? 'th17' : 'th16', bytes));
  assert.throws(() => parseWindowsClearRecords(game, bytes.subarray(0, -1)));
  assert.throws(() => parseWindowsClearRecords(game, windowsScoreFile(game, {badChecksum: true})));
});

async function seedThsss(factory, write) {
  const database = await new Promise((resolve, reject) => {
    const request = factory.open('thsss-saves', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const tx = database.transaction('files', 'readwrite'), store = tx.objectStore('files');
    write(store);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  database.close();
}

test('thsss upload limits count only the selected files and include the last byte', async () => {
  const factory = new IDBFactory();
  const size = 4 * 1024 * 1024;
  const content = btoa('a'.repeat(size));
  await seedThsss(factory, store => {
    store.put(content, 'Score.dat');
    store.put(content, 'Setting.INI');
    store.put(btoa('x'), 'Log.txt');
  });
  const read = names => readLocalSaveFiles('thsss', names, 'ja', factory);
  const names = ['Score.dat', 'Setting.INI'];
  assert.deepEqual((await read(names)).map(file => file.size), [size, size]);
  await assert.rejects(read([...names, 'Log.txt']), /upload limit/);
  await seedThsss(factory, store => store.put(btoa('a'.repeat(size + 1)), 'Score.dat'));
  await assert.rejects(read(['Score.dat']), /upload limit/);
});

test('thsss settings, file manager and replay list share one read-only save database', async () => {
  const factory = new IDBFactory();
  assert.deepEqual(await readLocalManagedFiles('thsss', 'ja', factory), []);
  assert.deepEqual(await factory.databases(), []);
  await seedThsss(factory, store => {
    store.put(btoa('S\0ÿ'), 'Score.dat');
    store.put(btoa('volume=2'), 'Setting.INI');
    store.put(btoa('log'), 'Log.txt');
    store.put(btoa('rpy'), 'Replay/thSSS_01.rpy');
    store.put('invalid', 'Other.dat');
    store.put('invalid', ['Score.dat']);
  });
  assert.deepEqual(await readLocalManagedFiles('thsss', 'ja', factory), [
    {path:'Log.txt', size:3}, {path:'Score.dat', size:3}, {path:'Setting.INI', size:8},
  ]);
  const [score] = await readLocalManagedFiles('thsss', 'ja', factory, 'Score.dat');
  assert.deepEqual([...score.bytes], [83,0,255]);
  const [file] = await readLocalSaveFiles('thsss', ['Score.dat'], 'ja', factory);
  assert.equal(file.name, 'Score.dat');
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [83,0,255]);
  const reader = createReplayStorageReader(() => ({indexedDB:factory, keyRange:IDBKeyRange}));
  assert.deepEqual((await reader.read('thsss')).map(item => item.path), ['replay/thSSS_01.rpy']);
});
