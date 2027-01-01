import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import vm from 'node:vm';

const {IDBFactory} = createRequire(new URL('../../../../launcher/package.json', import.meta.url))('fake-indexeddb');

// Execute the generated shells, with persistence keyed by the actual IDBFS
// mount point. This checks file ownership and reload ordering, not game logic.
async function openRuntime(directory, indexedDB, mode, saveFlags = [], {effects = [], host = {}} = {}) {
  const files = new Map(), links = new Map();
  let mount, backend, ready;
  const normalize = path => path.startsWith('/save/') ? links.get('/save') + path.slice(5) : path;
  const FS = {
    mkdirTree() {},
    mount(type, _options, root) { backend = type; mount = root; effects.push(root); },
    symlink(target, path) { links.set(path, target); },
    syncfs(populate, done) {
      assert.ok(mount, 'a temporary save must never invoke IDBFS sync');
      backend.syncfs({mountpoint: mount}, populate, done);
    },
    persist(populate, done) {
      const request = indexedDB.open(mount, 21);
      request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA');
      request.onerror = () => done(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('FILE_DATA', populate ? 'readonly' : 'readwrite');
        tx.oncomplete = () => {db.close(); done();};
        tx.onabort = () => {db.close(); done(tx.error);};
        const store = tx.objectStore('FILE_DATA');
        if (populate) {
          const scan = store.openCursor();
          scan.onsuccess = () => {
            const entry = scan.result;
            if (entry) {files.set(entry.key, entry.value.contents); entry.continue();}
          };
        } else {
          store.clear();
          for (const [path, contents] of files) if (path.startsWith(mount + '/'))
            store.put({mode: 0o100644, contents, timestamp: new Date()}, path);
        }
      };
    },
    writeFile(path, bytes) { files.set(normalize(path), Uint8Array.from(bytes)); },
    readFile(path) {
      const value = files.get(normalize(path));
      if (!value) throw Error('ENOENT: ' + path);
      return value;
    },
    unlink(path) { assert.ok(files.delete(normalize(path)), path); },
    readdir(path) {
      return [...new Set([...files.keys()].filter(key => key.startsWith(path + '/'))
        .map(key => key.slice(path.length + 1).split('/')[0]))];
    },
    stat(path) { return files.has(path) ? {mode: 0o100644, size: files.get(path).length} : {mode: 0}; },
    isFile(mode) { return (mode & 0o170000) === 0o100000; },
    isDir(mode) { return mode === 0; },
    analyzePath(path) { return {exists: files.has(normalize(path))}; },
  };
  const IDBFS = {
    DB_STORE_NAME: 'FILE_DATA',
    syncfs(_mount, populate, done) {FS.persist(populate, done);},
    getLocalSet(_mount, done) {done(null, files);},
    getRemoteSet(_mount, done) {done(null, indexedDB);},
    reconcile(source, _target, done) {FS.persist(source === indexedDB, done);},
  };
  const core = {FS, IDBFS, HEAPU8: new Uint8Array(2048),
    _eagler_room_hud_buffer: () => 0,
    _th09_room_preview: () => 1,
    _th09_file_buffer: () => 8, _th09_file_valid: () => 1,
    _th09_keys_clear() {}, _th09_loop_pause() {}};
  const element = {addEventListener() {}, focus() {}};
  const packaged = file => import(pathToFileURL(join(directory, file)));
  const {bindWebGLPresentation} = await packaged('webgl-presentation.mjs');
  const {exportReplayName, importReplayName} = await packaged('motion-replay.mjs');
  const {createBrowserKeyboard} = await packaged('directory-keyboard.mjs');
  const {createAutoReplay} = await packaged('auto-replay.mjs');
  const {loadTemporarySave, roomSaveBackend, soloSaveBackend} = await packaged('save-sync.mjs');
  const context = {
    bindWebGLPresentation, loadTemporarySave, roomSaveBackend, soloSaveBackend, indexedDB,
    loadModule(file) {
      assert.equal(mode, 'multiplayer', 'ordinary save mount must not load a room module');
      return packaged(file);
    },
    console, URLSearchParams, Uint8Array, ArrayBuffer, TextDecoder, performance,
    exportReplayName, importReplayName, createBrowserKeyboard, createAutoReplay, scanCodes: {},
    createModule: async () => {effects.push('module'); return core;},
    location: {search: '?managedData=1&runtimeEpoch=1' + (mode ? '&runtimeVariant=' + mode : '')
      + saveFlags.map(value => '&temporarySave=' + encodeURIComponent(value)).join(''), origin: 'https://test.invalid'},
    window: {addEventListener(name) {if (name === 'message') effects.push('receiver');}},
    document: {querySelector: () => element,
      body: element, addEventListener() {}},
    parent: {...host, postMessage(message) {if (message.event === 'ready') ready = message;}, __eaglerPrepareManagedRuntimeDataV1: async () => ({buffer: new ArrayBuffer(1000000)})},
    fetch: async () => ({ok: true, arrayBuffer: async () => new ArrayBuffer(1)}),
  };
  context.window.document = context.document;
  context.document.defaultView = context.window;
  context.window.frameElement = {isConnected: true, contentWindow: context.window, contentDocument: context.document};
  const source = (await readFile(join(directory, 'shell.mjs'), 'utf8')).replace(/^import .*;\r?\n/gm, '').replace(/^export (?=const temporarySaveVersion\b)/m, '')
    .replace(/\bimport\(/g, 'loadModule(');
  const command = await vm.runInNewContext('(async()=>{\n' + source + '\nawait initialized; return command;})()', context);
  return {command, FS, mount, links, ready};
}

test('one packaged shell isolates normal and multiplayer saves and Replay across reloads', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'th09-storage-'));
  try {
    await mkdir(join(temporary, 'scripts'));
    await cp(new URL('../../../../ports/th09/web/scripts/build-eagler.mjs', import.meta.url), join(temporary, 'scripts/build-eagler.mjs'));
    await cp(new URL('../../../../ports/th09/web/sdl-runtime/', import.meta.url), join(temporary, 'sdl-runtime'), {recursive: true});
    const compiled = join(temporary, 'artifacts/sdl-release'), fonts = join(temporary, 'assets/sdl-native');
    await mkdir(compiled, {recursive: true}); await mkdir(fonts, {recursive: true});
    // Use the release ABI, whose required multiplayer exports are validated.
    const wasm = await readFile(process.env.TH09_RELEASE_WASM || new URL('../../../../ports/th09/web/artifacts/sdl-release/th09.wasm', import.meta.url));
    await writeFile(join(compiled, 'th09.wasm'), wasm);
    const loader = 'export default function() {}';
    const execution = {
      sha256: createHash('sha256').update(wasm).digest('hex'),
      loaderSha256: createHash('sha256').update(loader).digest('hex'),
    };
    await writeFile(join(compiled, 'th09.mjs'), loader.replace('() {}','(){} '));
    await writeFile(join(compiled, 'build.json'), JSON.stringify({kind: 'th09-native-web-release-candidate',
      builtAt: new Date().toISOString(), ...execution}));
    for (const name of ['cp932.bin', 'blend.bin']) await writeFile(join(fonts, name), 'fixture');
    const env = {...process.env}; delete env.TH09_OUTPUT; delete env.TH09_RUNTIME_ASSETS;
    delete env.TH09_PACKAGE_OUTPUT; delete env.EAGLER_RUNTIME_OUTPUT;
    env.EAGLER_COMMON_ROOT = fileURLToPath(new URL('../../../../common/',import.meta.url));
    const pack = () => spawnSync(process.execPath, [join(temporary, 'scripts/build-eagler.mjs')],
      {encoding: 'utf8', windowsHide: true, env});
    const mixed = pack();
    assert.notEqual(mixed.status, 0, 'an equally sized loader from another build must be rejected');
    assert.match(mixed.stderr, /loader/i);
    await writeFile(join(compiled, 'th09.mjs'), loader);
    const result = pack();
    assert.equal(result.status, 0, result.stderr);
    const directory = join(temporary, 'build-eagler');
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'manifest.json'))).execution, execution);
    const databases = new IDBFactory();
    const normal = await openRuntime(directory, databases);
    const multiplayer = await openRuntime(directory, databases, 'multiplayer', [], {
      host: {__eaglerSoloSaveSignalV1() {assert.fail('room mount requested the solo writer');}},
    });
    await assert.rejects(openRuntime(directory, databases, 'invalid'), /Invalid TH09 Runtime variant/);
    assert.equal(normal.mount, '/savesth09'); assert.equal(multiplayer.mount, '/savesth09mp');
    assert.equal(normal.links.get('/save'), normal.mount);
    assert.equal(multiplayer.links.get('/save'), multiplayer.mount);
    const names = ['score.dat', 'th09.cfg', 'replay/th9_01.rpy'];
    for (const [runtime, marker] of [[normal, 1], [multiplayer, 2]]) {
      for (const path of names) await runtime.command({command: 'write', path, bytes: [marker]});
      // Native C++ uses /save, while Launcher file commands use the mounted root.
      assert.equal(runtime.FS.readFile('/save/score.dat')[0], marker);
    }
    for (const [mode, marker] of [['normal', 1], ['multiplayer', 2]]) {
      const runtime = await openRuntime(directory, databases, mode);
      const listed = await runtime.command({command: 'list'});
      assert.deepEqual(Array.from(listed.files, file => file.path).sort(), [...names].sort());
      for (const path of names) {
        const result = await runtime.command({command: 'read', path: runtime.mount + '/' + path});
        assert.deepEqual(Array.from(result.bytes), [marker]);
      }
    }
    for (const flags of [[''], ['0'], ['true'], ['1 '], ['1', '1'], ['0', '1'], ['1', '']]) {
      const effects = [];
      await assert.rejects(openRuntime(directory, databases, 'multiplayer', flags, {effects}), /临时存档参数/);
      assert.deepEqual(effects, [], 'reject before installing the command receiver or creating the filesystem');
    }
    const normalAgain = await openRuntime(directory, databases, 'normal', ['1']);
    assert.equal(normalAgain.mount, normal.mount);
    assert.equal(normalAgain.ready.temporarySave, undefined);
    assert.equal(multiplayer.ready.temporarySave, undefined);
    const ordinary = await openRuntime(directory, databases, 'normal', ['', '1']);
    assert.equal(ordinary.mount, normal.mount);
    assert.equal(ordinary.FS.readFile('/save/score.dat')[0], 1);

    const roomOnly = {__eaglerRoomSaveSignalV1() {assert.fail('solo mount requested the room writer');}};
    const legacy = await openRuntime(directory, databases, 'normal', [], {host: roomOnly});
    await legacy.command({command: 'write', path: 'score.dat', bytes: [6]});
    const refused = {...roomOnly, __eaglerSoloSaveSignalV1: () => null};
    const effects = [];
    await assert.rejects(openRuntime(directory, databases, 'normal', [], {host: refused, effects}), {name: 'AbortError'});
    assert.ok(!effects.includes('/savesth09'), 'a refused writer must not mount IDBFS');
    const owner = new AbortController();
    const host = {...roomOnly, __eaglerSoloSaveSignalV1(game, epoch) {
      assert.equal(game, 'th09'); assert.equal(epoch, 1);
      return owner.signal;
    }};
    const writer = await openRuntime(directory, databases, 'normal', [], {host});
    assert.equal(writer.FS.readFile('/save/score.dat')[0], 6);
    await writer.command({command: 'write', path: 'score.dat', bytes: [9]});
    owner.abort();
    writer.FS.writeFile('/save/score.dat', [8]);
    writer.FS.unlink('/save/replay/th9_01.rpy');
    await assert.rejects(writer.command({command: 'sync'}), {name: 'AbortError'});
    const current = await openRuntime(directory, databases, 'normal');
    assert.equal(current.FS.readFile('/save/score.dat')[0], 9);
    assert.equal(current.FS.readFile('/save/replay/th9_01.rpy')[0], 1);

    const replay = 'replay/guest/th9_ud0000.rpy';
    await multiplayer.command({command: 'write', path: replay, bytes: [3], replayMatch: {
      schema: 'eagler-touhou/th09-match-replay/1', names: ['guest', 'host'], startedAt: 1, frames: 90, winner: 1,
    }});
    const copy = await openRuntime(directory, databases, 'multiplayer', ['1']);
    assert.equal(copy.mount, undefined);
    assert.equal(copy.ready.temporarySave, true);
    assert.equal(copy.ready.temporarySaveVersion, 1);
    assert.equal(copy.links.get('/save'), multiplayer.mount);
    assert.equal(copy.FS.readFile('/save/score.dat')[0], 2);
    assert.equal(copy.FS.readFile('/save/' + replay)[0], 3);
    const listing = await copy.command({command: 'list'});
    assert.equal(listing.files.find(item => item.path === replay).replayMatch.frames, 90);
    await assert.rejects(copy.command({command: 'remove', path: replay}), /临时副本/);
    await assert.rejects(copy.command({command: 'write', path: 'score.dat', bytes: [6]}), /临时副本/);

    // The first tab saves after the copy was populated. In-game writes in the
    // second tab stay readable there, without restoring the old directory.
    const newer = 'replay/guest/th9_ud0001.rpy';
    await multiplayer.command({command: 'write', path: newer, bytes: [4]});
    await multiplayer.command({command: 'write', path: 'score.dat', bytes: [5]});
    copy.FS.writeFile('/save/score.dat', [7]);
    copy.FS.writeFile('/save/' + newer, [8]);
    const synced = await copy.command({command: 'sync'});
    assert.equal(synced.temporarySave, true);
    assert.equal(synced.temporarySaveVersion, 1);
    assert.equal((await copy.command({command: 'read', path: newer})).bytes[0], 8);
    const fresh = await openRuntime(directory, databases, 'multiplayer');
    assert.equal(fresh.FS.readFile('/save/score.dat')[0], 5);
    assert.equal(fresh.FS.readFile('/save/' + newer)[0], 4);
    await assert.rejects(multiplayer.command({command: 'read', path: '/savesth09/score.dat'}), /存档路径无效/);
    await multiplayer.command({command: 'remove', path: 'replay/th9_01.rpy'});
    await multiplayer.command({command: 'sync'});
    const reloadedNormal = await openRuntime(directory, databases, 'normal');
    assert.equal((await reloadedNormal.command({command: 'read', path: 'replay/th9_01.rpy'})).bytes[0], 1);
    const reloadedMultiplayer = await openRuntime(directory, databases, 'multiplayer');
    await assert.rejects(reloadedMultiplayer.command({command: 'read', path: 'replay/th9_01.rpy'}), /ENOENT/);
  } finally { await rm(temporary, {recursive: true, force: true}); }
});
