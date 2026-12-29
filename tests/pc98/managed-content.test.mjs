import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import {relayGameplayPayload} from '../../services/relay/src/relay-flow-control.mjs';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {contentPack} from './content-pack.mjs';

const require = createRequire(new URL('../../launcher/package.json', import.meta.url));
const {IDBFactory, IDBKeyRange} = require('fake-indexeddb');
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
