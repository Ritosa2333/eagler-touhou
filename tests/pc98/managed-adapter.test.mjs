import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const root = resolve(import.meta.dirname, '../..');
const require = createRequire(new URL('../../launcher/package.json', import.meta.url));
const { build } = require('esbuild');
const { IDBFactory } = require('fake-indexeddb');

// Keep the authored shell, input adapters and shared keyboard bridge. Substitute
// the native engine and DOM widgets that expect a built browser runtime.
const engine = `
import {openRoom, takeRoomWait} from './pc98-web-room.mjs';
  const boundary = globalThis.boundary;
  boundary.openRoom = openRoom;
boundary.takeRoomWait = takeRoomWait;
  export const managedAPI = boundary.api;
  export function createNativeSolo({input}) { boundary.input = input; return managedAPI; }
  export const createNativeRoom = createNativeSolo;
  export const createNativeRoomPreview = () => boundary.preview;
`;
const boundaries = {
  './app.js': engine,
  './netplay/app.js': engine,
  './netplay/room.js': engine,
  './managed-native-solo.mjs': engine,
  './native/soew-full.mjs': 'export default () => globalThis.boundary.createModule();',
  './managed-native-room.mjs': engine,
  './pc98-browser-bindings.mjs': 'export function browserBindings(){return {};}',

  './managed-solo.mjs': engine,
  './managed-data.mjs': `
    export const ManagedContent = {open: async () => ({files: new Set(), install(){}})};
    export function installManagedWorkers() {}
  `,
  './managed-preview.mjs': 'export const titlePreview = () => globalThis.boundary.preview;',
  './pc98-game-fps.mjs': 'export function mountGameFps() { return {update(){}}; }',
  './bgm-version.js': 'export function setManagedBgmVersion() {}',
  './managed-room-layout.mjs': 'export function mountManagedRoom() {}',
  './pc98-managed-spectator.mjs': 'export function createManagedSpectator(){ throw Error("spectator not installed"); }',
};

async function compileShell(game) {
  const owner = resolve(root, 'ports', game, 'web');
  const shell = resolve(owner, 'managed-shell.mjs');
  const built = await build({
    entryPoints: [shell], bundle: true, write: false, format: 'esm', platform: 'browser', logLevel: 'silent',
    plugins: [{
      name: 'pc98-test-boundaries',
      setup(ctx) {
        ctx.onResolve({filter: /^\.\//}, ({path, importer, resolveDir}) => {
          if (importer === shell && Object.hasOwn(boundaries, path)) return {path, namespace: 'boundary'};
          if (path === './native/soew-full.mjs') return {path, namespace: 'boundary'};
          if (path === './native/runtime-fonts.mjs') return {path: resolve(root, 'common/browser/runtime-fonts.mjs')};
          if (path === './story-languages.mjs') return {path: resolve(root, 'common/contracts/th03/story-languages.mjs')};
          if (path === './pc98-web-room.mjs') return {path: resolve(root, 'common/families/pc98/room/WebRoom.mjs')};
          if (path === './pc98-browser-bindings.mjs') return {path, namespace: 'boundary'};
          const shared = resolve(root, 'common/browser', path);
          if (!existsSync(resolve(resolveDir, path)) && existsSync(shared)) return {path: shared};
        });
        ctx.onLoad({filter: /./, namespace: 'boundary'}, ({path}) => ({contents: boundaries[path]}));
      },
    }],
  });
  return built.outputFiles[0].text;
}

async function fixture(source, game, multiplayer) {
  const messages = [],
    calls = [],
    listeners = new Map(),
    requests = new Map(),
    timers = [];
  let clock = 0;
  const boundary = {
    preview: {
      stop() {
        calls.push('preview-stop');
      },
      async prepare() {
        calls.push('prepare');
        return {};
      },
    },
    api: {
      inputScene: () => 1,
      async sync() {
        calls.push('sync');
      },
      async start({options}) {
        boundary.options = options;
        calls.push('start');
      },
      stop() {
        calls.push('stop');
      },
      async files(message) {
        calls.push(message.command);
        return context.__eaglerPC98FileCommands?.(message) ?? {};
      },
      async playback() {
        throw Error('unsupported playback');
      },
      health: () => ({ frames: 12, audio: {} }),
    },
  };
  const parent = {
    postMessage(message) {
      messages.push(message);
      requests.get(message.request)?.(message);
      requests.delete(message.request);
    },
    __eaglerPrepareManagedRuntimeDataV1: async () => ({ buffer: new ArrayBuffer(0) }),
  };
  const context = {
    boundary,
    indexedDB: new IDBFactory(),
    crypto, Blob, Response, DecompressionStream,
    parent,
    URL,
    Uint8Array,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    console,
    queueMicrotask,
    location: {
      href: `https://test.invalid/${game}?runtimeEpoch=7&runtimeVariant=${multiplayer ? 'multiplayer' : 'normal'}`,
      origin: 'https://test.invalid',
    },
    addEventListener(type, fn) {
      const rows = listeners.get(type) ?? [];
      rows.push(fn);
      listeners.set(type, rows);
    },
    setInterval(fn) {
      timers.push(fn);
    },
    performance: { now: () => clock },
    fetch: async () => ({ text: async () => '' }),
    DOMParser: class {
      parseFromString() {
        return { querySelectorAll: () => [], body: { childNodes: [] } };
      }
    },
    innerWidth: 640,
    innerHeight: 400,
    document: {
      head: { append() {} },
      body: { replaceChildren() {} },
      addEventListener() {},
      querySelector: () => ({ setAttribute() {}, getBoundingClientRect: () => ({ width: 640, height: 400, left: 0, top: 0 }) }),
      createElement: () => ({}),
      getElementById: () => ({ remove() {} }),
    },
  };
  context.window = context;
  await runInNewContext(`(async()=>{${source}\n})()`, context);
  const flush = setImmediate;
  function send(command, extra = {}, edge = {}) {
    const message = {
      protocol: 'eagler-touhou/1',
      game,
      epoch: 7,
      request: String(messages.length),
      command,
      ...extra,
    };
    for (const callback of listeners.get('message') ?? [])
      callback({ source: parent, origin: context.location.origin, data: message, ...edge });
  }
  function rpc(command, extra = {}) {
    // An IndexedDB transaction may complete several turns after the IPC request.
    return new Promise(resolve => {
      requests.set(String(messages.length), resolve);
      send(command, extra);
    });
  }
  const configure = (options) => rpc('configure', { music: 'none', language: 'ja', options });
  const input = () => boundary.input ?? context.__eaglerPC98Input;
  const submit = (command, extra = {}) =>
    context.__eaglerDirectInputBridge.submit({
      protocol: 'eagler-touhou/1',
      game,
      epoch: 7,
      command,
      ...extra,
    });
  return {
    context,
    messages,
    calls,
    send,
    rpc,
    flush,
    configure,
    timers,
    input,
    submit,
    advance(value) {
      clock = value;
    },
  };
}

for (const game of ['th01', 'th02', 'th03', 'th04']) {
  let compiled;
  for (const multiplayer of [false, true]) {
    const variant = multiplayer ? 'multiplayer' : 'normal';
    const setup = async () => fixture(await (compiled ??= compileShell(game)), game, multiplayer);
    const save = {th01:'scores.dat', th02:'soew-settings.json', th03:'PODD.CFG', th04:'GENSOU.SCR'}[game];
    test(`${game}/${variant} pc98 files: imports, reads, retries and protects a live game`, async () => {
      const f = await setup();
      const root = (game === 'th02' ? '/soew/save' : '/saves' + game) + (multiplayer ? 'mp' : '');
      assert.equal(f.messages.at(-1).saveRoot, root);
      const write = (path, bytes) => f.rpc('write', {path, bytes});
      assert.equal((await write(root + '/' + save, [1,2,3])).ok, true);
      assert.equal((await write(save, [1,256])).ok, false);
      assert.deepEqual([...(await f.rpc('read', {path:save})).bytes], [1,2,3]);
      assert.equal((await write('replay/x.' + game.toUpperCase() + 'R', [1])).ok, false);
      assert.equal((await write('../' + save, [4])).ok, false);
      assert.equal((await write(save, [5,6])).ok, true);
      assert.deepEqual((await f.rpc('list')).files.map(file => file.path).join(','), save);
      assert.equal((await f.configure({})).ok, true);
      assert.equal((await f.rpc('launch')).ok, true);
      assert.equal((await write(save, [7])).ok, false);
      assert.equal((await f.rpc('remove', {path:save})).ok, false);
      assert.deepEqual([...(await f.rpc('read', {path:save})).bytes], [5,6]);
      assert.equal((await f.rpc('network-cancel')).ok, true);
      assert.equal((await f.rpc('remove', {path:save})).ok, true);
      assert.equal((await f.rpc('read', {path:save})).ok, false);
    });
    if (game === 'th02') test(`${game}/${variant} retries the replay parser and releases its scratch file`, async () => {
      const f = await setup();
      const scratch = new Map();
      let attempts = 0;
      f.context.boundary.createModule = async () => {
        if (++attempts === 1) throw Error('interrupted');
        return {
          FS: {
            writeFile: (path, bytes) => scratch.set(path, bytes),
            analyzePath: path => ({exists:scratch.has(path)}),
            unlink: path => scratch.delete(path),
          },
          _soew_full_validate_replay: () => scratch.get('/tmp/validate.rep')[0] === 7,
        };
      };
      const path = 'replay/import.rep';
      const write = bytes => f.rpc('write', {path, bytes});
      assert.match((await write([7])).error, /interrupted/);
      assert.equal((await write([8])).ok, false);
      assert.equal(scratch.size, 0);
      assert.deepEqual([...(await f.rpc('list')).files], []);
      assert.equal((await write([7,1])).ok, true);
      assert.equal((await write([7,2])).ok, false);
      assert.deepEqual([...(await f.rpc('read', {path})).bytes], [7,1]);
      assert.equal((await f.rpc('remove', {path})).ok, true);
      assert.equal((await write([7,3])).ok, true);
      assert.equal(attempts, 2);
      assert.equal(scratch.size, 0);
    });
    if (game === 'th03') test(`${game}/${variant} only the replay viewer may import during playback`, async () => {
      const {encodeReplay} = await import('../../ports/th03/web/native-replay.mjs');
      const room = [...await encodeReplay([[0,0]], false, Uint8Array.of(1))];
      const solo = [...await encodeReplay([[0,0,0,0,0]], false, Uint8Array.of(1), {mode:'solo', files:{}})];
      const [bytes, wrongMode] = multiplayer ? [room, solo] : [solo, room];
      const path = 'replay/one.th03r';
      for (const options of [{}, {replayViewer:'true'}, {netplayMode:'lan'}, {netplayUrl:'wss://example.invalid'}, {netplaySpectator:true}, {multiplayerPreflight:true}]) {
        const f = await setup();
        assert.equal((await f.configure({replayViewer:true, ...options})).ok, true);
        assert.equal((await f.rpc('launch')).ok, true);
        assert.equal((await f.rpc('write', {path:save, bytes})).ok, false);
        const viewer = !Object.keys(options).length;
        if (viewer) {
          assert.equal((await f.rpc('write', {path, bytes:wrongMode})).ok, false);
          assert.equal((await f.rpc('list')).files.some(file => file.path === path), false);
        }
        assert.equal((await f.rpc('write', {path, bytes})).ok, viewer);
        assert.equal((await f.rpc('remove', {path})).ok, viewer);
      }
    });
    test(`${game}/${variant} pc98 protocol: authenticates, configures, reports frames and retires input`, async () => {
      const f = await setup();
      assert.equal(f.messages.at(-1).event, 'ready');
      assert.equal(f.messages.at(-1).roomPreview, multiplayer);
      assert.equal((await f.rpc('launch')).ok, false);
      const count = f.messages.length;
      f.send('configure', { epoch: 6 });
      f.send('configure', { game: 'th99' });
      f.send('configure', { protocol: 'other' });
      f.send('configure', {}, { source: {} });
      f.send('configure', {}, { origin: 'https://other.invalid' });
      await f.flush();
      assert.equal(f.messages.length, count);
      assert.equal((await f.configure({ touchEnabled: true })).ok, true);
      if (multiplayer) assert.equal((await f.rpc('prepare-room')).ok, true);
      f.calls.length = 0;
      assert.equal((await f.rpc('launch', { launchSerial: 42 })).ok, true);
      assert.ok(f.calls.includes('start'));
      f.advance(1100);
      f.timers[0]();
      assert.equal(f.messages.find((m) => m.event === 'first-frame').launchSerial, 42);
      assert.ok(f.messages.some((m) => m.event === 'frame-health'));
      assert.ok(f.messages.every((m) => m.epoch === 7 && m.game === game));
      assert.equal((await f.rpc('unsupported')).ok, false);
      assert.match(f.messages.at(-1).error, /运行命令/);
      assert.equal(f.submit('keyboard-clear'), true);
      f.calls.length = 0;
      assert.equal((await f.rpc('network-cancel')).ok, true);
      assert.equal(f.messages.findLast((m) => m.event === 'exit').status, 'success');
      assert.deepEqual(f.calls.filter((call) => call === 'sync' || call === 'stop').slice(0, 2), [
        'sync',
        'stop',
      ]);
      assert.equal(f.submit('keyboard-clear'), false);
    });
    if (multiplayer) test(`${game} only reports input waits from the authorized Web launch`, async () => {
      const f = await setup();
      const peer = f.context.boundary;
      const options = {netplayPlayer: 1, netplayPlayerCount: 2,
        netplayUrl: 'ws://test.invalid/?room=' + game + 'mp-1234&run=7&player=1&member=b&roomInstance=r'};
      assert.equal((await f.configure(options)).ok, true);
      assert.equal((await f.rpc('launch', {launchSerial: 82, netplayWaitOnInputLoss: true})).ok, true);
      const observe = peer.takeRoomWait(peer.options);
      assert.equal(typeof observe, 'function');
      observe(true, 0);
      observe(true, 14999);
      const waits = () => f.messages.filter(m => m.event === 'runtime-info' && 'netplayInputWaiting' in m);
      assert.deepEqual(waits(), []);
      observe(true, 15000);
      observe(true, 30001);
      observe(false, 30100);
      assert.deepEqual(waits().map(m => [m.launchSerial, m.netplayInputWaiting]), [[82, true], [82, false]]);
      assert.equal((await f.rpc('network-cancel')).ok, true);
      assert.equal((await f.configure(options)).ok, true);
      assert.equal((await f.rpc('launch', {launchSerial: 83})).ok, true);
      assert.equal(peer.takeRoomWait(peer.options), undefined);
    });

    if (multiplayer && game !== 'th04') test(`${game} only reports input waits from the authorized mixed launch`, async () => {
      const f = await setup();
      const peer = f.context.boundary;
      const url = new URL('ws://test.invalid/?room=' + game + 'mp-1234&run=1&pc98Native=1&player=0&member=m&roomInstance=r');
      url.searchParams.set('runtimeGeneration', 'a'.repeat(64));
      const options = {netplayPlayer: 0, netplayPlayerCount: 2, netplaySeed: 12, netplayLoadouts: [{}, {}]};
      const launch = {netplayWaitOnInputLoss: true, launchSerial: 72};
      f.context.__eaglerPeerTransport = {};
      for (const [netplayUrl, command, expected] of [
        [url.href, launch, 1],
        [url.href, {launchSerial: 73}, 0],
        [url.href, {...launch, launchSerial: 0}, 0],
        [url.href + '&spectator=other', launch, 0],
        [url.href + '&lobby=other', launch, 0],
        [url.href.replace('player=0', 'player=1'), launch, 0],
        [url.href.replace('member=m', 'member='), launch, 0],
        [url.href.replace('roomInstance=r', 'roomInstance='), launch, 0],
      ]) {
        assert.equal((await f.configure({...options, netplayUrl})).ok, true);
        assert.equal((await f.rpc('launch', command)).ok, true);
        let capability, state = 1;
        const room = peer.openRoom({title: Number(game.slice(2)), options: peer.options, instantiate: () => ({
          memory: {buffer: new ArrayBuffer(8192)}, pc98_room_identity: () => 1, pc98_room_text: () => 0,
          pc98_room_connect(...args) { capability = args.at(-1); return 1; },
          pc98_room_pump: () => state, pc98_room_close() {},
        })});
        assert.equal(capability, expected);
        assert.equal(room.pump(), true);
        if (expected) {
          state = 3;
          assert.equal(room.pump(), true);
          state = 2;
          assert.equal(room.pump(), false);
          state = 1;
          assert.equal(room.pump(), true);
        }
        room.close();
        assert.equal((await f.rpc('network-cancel')).ok, true);
      }
      const waits = f.messages.filter(m => m.event === 'runtime-info' && 'netplayInputWaiting' in m);
      assert.deepEqual(waits.map(m => [m.launchSerial, m.netplayInputWaiting]), [[72, true], [72, false]]);
    });

    test(`${game}/${variant} pc98 touch: validates sensitivity and applies scaled motion`, async () => {
      const f = await setup();
      for (const value of [99, 301, NaN, Infinity, '150'])
        assert.equal((await f.configure({ touchSensitivity: value })).ok, false);
      // Ten canvas pixels at three sensitivities, as Q4 motion at the engine boundary.
      for (const [touchSensitivity, expected] of [
        [100, 160],
        [150, 240],
        [300, 480],
      ]) {
        const session = await setup();
        assert.equal(
          (await session.configure({ touchSensitivity, touchEnabled: true, touchMovementMode: 'touch' })).ok,
          true,
        );
        assert.equal((await session.rpc('launch')).ok, true);
        const input = session.input();
        assert.equal(session.submit('direct-touch', { type: 'down', id: 1, x: 0.25, y: 0.25 }), true);
        assert.equal(
          session.submit('direct-touch', { type: 'move', id: 1, x: 0.25 + 1 / 64, y: 0.25, epoch: 6 }),
          false,
        );
        assert.equal(
          session.submit('direct-touch', { type: 'move', id: 1, x: 0.25 + 1 / 64, y: 0.25 }),
          true,
        );
        assert.equal(input.motion().x, expected);
        assert.equal(input.motion().x, 0);
        assert.equal(session.submit('touch-cancel'), true);
        assert.equal(input.motion().active, false);
      }
    });
    test(`${game}/${variant} pc98 gamepad: maps all actions through the authenticated Launcher owner`, async () => {
      const f = await setup();
      let actions = 0,
        seat;
      const owner = (f.context.__eaglerGamepadMapping = {
        schema: 'eagler-touhou/gamepad-input/1',
        protocol: 'eagler-touhou/1',
        game,
        epoch: 7,
        origin: f.context.location.origin,
        sample(value) {
          seat = value;
          return actions;
        },
        enabled: () => true,
        clear() {},
      });
      assert.equal((await f.configure({ netplayPlayer: 2 })).ok, true);
      assert.equal((await f.rpc('launch')).ok, true);
      const input = f.input();
      const expected =
        game === 'th03' ? [512, 16, 32, 128, 1, 2, 4, 8, 256] : [32, 16, 64, 128, 1, 2, 4, 8, 256];
      for (const [index, mask] of [1, 2, 4, 8, 16, 32, 64, 128, 512].entries()) {
        actions = mask;
        assert.equal(input.sample(), expected[index], `semantic action ${mask}`);
        assert.equal(seat, 2);
      }
      actions = 32;
      owner.epoch = 6;
      assert.equal(input.sample(), 0);
      owner.epoch = 7;
      owner.origin = 'https://other.invalid';
      assert.equal(input.sample(), 0);
      owner.origin = f.context.location.origin;
      await f.rpc('network-cancel');
      assert.equal(input.sample(), 0);
    });
  }
}
