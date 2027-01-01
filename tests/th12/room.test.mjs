import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test, {after} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {authoredSourcesPlugin} from '../../launcher/lib/authored-source-resolution.mjs';
import {hostedRuntime} from '../runtime/hosted-runtime.mjs';

const launcher = realpathSync(resolve(import.meta.dirname, '../../launcher'));
const {build, transform} = createRequire(join(launcher, 'package.json'))('esbuild');
const work = mkdtempSync(join(tmpdir(), 'th12-room-'));
after(() => rmSync(work, {recursive: true, force: true}));
const outfile = join(work, 'network.mjs');
await build({absWorkingDir: launcher, entryPoints: ['app/models/gameplay-network.ts'], outfile,
  bundle: true, platform: 'node', format: 'esm', plugins: [authoredSourcesPlugin(launcher)]});
const {createGameplayNetwork} = await import(pathToFileURL(outfile));

const entry = resolve(import.meta.dirname, '../../ports/th12-mp/site/game-sdl.mjs');
const fromGame = createRequire(entry);
const {code} = await transform(readFileSync(entry, 'utf8'), {
  format: 'cjs', define: {'import.meta.url': 'location.href'},
});

async function room({mountError, spectator = false, renderScale} = {}) {
  const {window, parent, location, ready, send, events} = hostedRuntime('th12');
  const canvas = Object.assign(new EventTarget(), {textContent: '', focus() {}});
  const document = Object.assign(new EventTarget(), {
    hidden: false, documentElement: {dataset: {}}, querySelector: () => canvas,
  });
  const calls = {starts: 0, ticks: 0, stops: 0, flushes: 0, saves: [], audio: [], errors: []};
  const frames = [], files = new Map(), written = new Map();
  let native, scene = 'title', now = 0;
  const session = {
    active: false, error: null,
    async launch() { this.active = true; },
    async save({force}) { calls.saves.push({active: this.active, force}); },
    stop() { this.active = false; calls.stops++; },
    tick() { calls.ticks++; if (this.error) throw this.error; return []; },
  };
  const state = new Float64Array(27);
  state.set([1, 27, 1, 2, 1]);
  const core = {
    FS: {
      readdir: () => Array.from(files.keys(), path => path.split('/').at(-1)),
      stat: () => ({mode: 0}), isDir: () => false, readFile: path => files.get(path),
    },
    HEAPU8: new Uint8Array(state.buffer),
    _th12_host_state_values: () => 0,
    UTF8ToString: ptr => ptr === 1 ? scene : 'game',
    _th12_host_options() {}, _th12_host_music_mode() {}, _th12_host_mp_ready: () => 1,
    _th12_mp_pump: () => 1, _th12_host_clear() {}, _th12_host_controls() {},
    _th12_host_audio: paused => calls.audio.push(paused),
    _th12_host_mp_start() { scene = 'playing'; calls.starts++; },
    _th12_host_mp_room() { scene = 'title'; core.th12MultiplayerRoom(); },
    _th12_host_flush() { calls.flushes++; },
    callMain(args) { calls.args = Array.from(args); native.th12Started(); return 0; },
  };
  const store = {
    list: async () => [], sync: async () => {},
    write: async (path, bytes) => written.set(path, bytes.slice()),
  };
  const doubles = {
    './runtime/sdl/touhou12.mjs': async callbacks => { native = callbacks; return core; },
    './startup-branding.mjs': {installStartupBranding() {}},
    '../src/managed-input.mjs': {ManagedInput: class { clear() {} }},
    '../src/managed-data.mjs': {RuntimeAssets: class { managed = true; prepare() {} install() {} }},
    '../src/storage.mjs': {...fromGame('../src/storage.mjs'), openStore: async () => store},
    '../src/sdl-content.mjs': {mountSdlContent() { if (mountError) throw mountError; }},
    '../src/multiplayer.mjs': {...fromGame('../src/multiplayer.mjs'), createMultiplayerRuntime: () => session},
  };
  const page = {
    window: null, parent, location, document, URL, Uint8Array, console,
    require: name => doubles[name] ?? fromGame(name),
    addEventListener: window.addEventListener.bind(window),
    performance: {now: () => now}, requestAnimationFrame: fn => frames.push(fn),
    fetch: async () => Response.json({}),
    __eaglerCrashReporterV1: {fatal: error => calls.errors.push(error), bindCore() {}},
  };
  page.window = page;
  runInNewContext(code, page, {filename: entry});
  await ready;
  assert.equal(events.find(e => e.event === 'ready').roomReturn, true);
  await send('configure', {options: renderScale ? {renderScale} : {}, language: 'ja', music: 'none'});
  if (!mountError) assert.equal((await send('prepare-room')).presented, true);
  const options = {
    netplayMode: 'lan', netplayPlayer: 0, netplayPlayerCount: 2, netplayDifficulty: 1,
    ...(spectator ? {netplaySpectator: true, netplaySpectatorId: 'viewer-one'} : {}),
    netplayUrl: 'wss://test.invalid/?room=A&run=B', netplayAdonisMode: 0, netplaySeed: 1,
    netplayLoadouts: [{character: 0, shot: 0}, {character: 1, shot: 0}],
  };
  await send('configure', {options, language: 'ja', music: 'none'});
  return {
    page, core, session, events, calls, files, written, send,
    draw(nextScene = scene, time = now) {
      scene = nextScene;
      now = time;
      native.th12Frame();
      for (const poll of frames.splice(0)) poll();
    },
  };
}

function gameplay(t, page) {
  const peer = {inputOpen: false, controlOpen: false, pc: {connectionState: 'connected'}};
  page.__th12PeerTransport = page.__eaglerPeerTransport = {peers: new Map([[1, peer]])};
  page.__eaglerNetplayTransport = 'rtc';
  page.__eaglerNetplayPath = 'direct';
  const timers = new Set();
  const epoch = Number(page.location.searchParams.get('runtimeEpoch'));
  const model = createGameplayNetwork({
    runtime: {
      getSnapshot: () => ({epoch, game: 'th12', launched: true, runtimeInfo: {}}),
      getMidiEventContext: () => ({epoch, target: page, document: page.document}),
      subscribe: () => () => {},
    },
    context: () => ({product: 'th12mp', runtimeVariant: 'multiplayer', spectator: false,
      replayViewer: false, player: 0, playerCount: 2}),
    english: () => true, translate: key => key, now: () => 0,
    timers: {
      setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
      setInterval() {}, clearInterval() {},
    },
  });
  t.after(() => model.dispose());
  assert.equal(model.readNativeSnapshot()?.mode, 'lan');
  return {peer, model, poll() { for (const fn of [...timers]) { timers.delete(fn); fn(); } }};
}

test('th12 starts SDL at the selected room scale and keeps it for this renderer', async () => {
  for (const renderScale of [1, 2]) {
    const {calls, core, send} = await room({renderScale});
    assert.deepEqual(calls.args.slice(-2), ['--render-scale', String(renderScale)]);
    assert.equal(core.eaglerOptions.renderScale, renderScale);
    const configure = (value, ok) => send('configure', {music: 'none', options: {renderScale: value}}, ok);
    await configure(renderScale, true);
    await configure(3 - renderScale, false);
    assert.equal(core.eaglerOptions.renderScale, renderScale);
  }
});

test('th12 waits for both gameplay channels after SDL launch', async t => {
  const {page, core, send} = await room();
  await send('launch');
  const {peer, model, poll} = gameplay(t, page);
  assert.equal(page.Module, core);
  let ready = false;
  const waiting = model.waitForGameplayPath({isCurrent: () => true}).then(() => { ready = true; });
  await settle();
  assert.equal(ready, false);
  peer.inputOpen = true;
  poll();
  await settle();
  assert.equal(ready, false);
  peer.inputOpen = false;
  peer.controlOpen = true;
  poll();
  await settle();
  assert.equal(ready, false);
  peer.inputOpen = true;
  poll();
  await settle();
  assert.equal(ready, true);
  await waiting;
});

test('th12 reports one failed channel to the launcher and stops ticking it', async t => {
  const {page, core, session, calls, events, send, draw} = await room();
  await send('launch');
  const {model} = gameplay(t, page);
  session.error = Error('RTC peer P2 control channel error');
  for (let n = 0; n < 8; n++) core.th12MultiplayerTick(1, 0, 0, 0, n * 16);
  draw();
  assert.equal(calls.ticks, 1);
  assert.deepEqual(calls.errors, [session.error]);
  assert.deepEqual(events.filter(e => e.event === 'error').map(e => e.error), [session.error.message]);
  assert.deepEqual(calls.audio, [1]);
  assert.equal(model.readNativeSnapshot()?.failed, true);
  await assert.rejects(model.waitForGameplayPath({isCurrent: () => true}), /RTC peer P2 control channel error/);
});

test('th12 can save and start again after a failed session', async () => {
  const {core, session, page, calls, send, draw} = await room();
  await send('launch');
  session.error = Error('channel closed');
  core.th12MultiplayerTick(0, 0, 0, 0, 0);
  const returning = send('return-room');
  await settle();
  draw();
  await returning;
  assert.deepEqual(calls.saves, [{active: true, force: true}]);
  assert.equal(calls.stops, 1);
  assert.equal(calls.audio.at(-1), 0);
  assert.equal(page.__eaglerNetplayFailed, false);
  assert.equal(page.__eaglerNetplayError, '');
  session.error = null;
  await send('launch');
  core.th12MultiplayerTick(1, 0, 0, 0, 16);
  assert.equal(calls.ticks, 2);
});

test('th12 only leaves the current player launch on an explicit room departure', async () => {
  const {page, calls, events, send, draw} = await room();
  const notices = [];
  await send('launch', {launchSerial: 8});
  page.__eaglerPeerTransport = {notifyRunDeparture() { notices.push(calls.stops); }};
  for (const launchSerial of [undefined, 7, '8']) {
    const stale = send('return-room', {leaveRun: true, launchSerial}, false);
    await settle();
    draw('title');
    await stale;
  }
  assert.equal(calls.stops, 0);
  assert.deepEqual(notices, []);
  assert(!events.some(e => e.event === 'room-menu'));
  const leaving = send('return-room', {leaveRun: true, launchSerial: 8});
  await settle();
  draw('title');
  assert.equal((await leaving).presented, true);
  assert.deepEqual(notices, [0]);
  assert.equal(calls.stops, 1);
  await send('return-room', {leaveRun: true, launchSerial: 8}, false);
  assert.deepEqual(notices, [0]);
});

test('th12 spectator return does not announce a player departure', async () => {
  const {page, send, draw} = await room({spectator: true});
  await send('launch', {launchSerial: 8});
  page.__eaglerPeerTransport = {notifyRunDeparture() { assert.fail('spectator departure'); }};
  const leaving = send('return-room', {leaveRun: true, launchSerial: 8});
  await settle();
  draw('title');
  assert.equal((await leaving).presented, true);
});

test('th12 returns once after saving and presenting the title for the same launch', async () => {
  const {page, core, calls, events, files, written, send, draw} = await room();
  page.__eaglerPeerTransport = {notifyRunDeparture() { assert.fail('ordinary room return'); }};
  await send('launch', {launchSerial: 7});
  await send('launch', {launchSerial: 8}, false);
  assert.equal(calls.starts, 1);
  draw();
  assert.deepEqual(events.filter(e => e.event === 'first-frame').map(e => e.launchSerial), [7]);
  const path = '/savesth12/scoreth12.dat';
  files.set(path, Uint8Array.of(1, 2, 3));
  let completed = false;
  core.th12MultiplayerRoom();
  const returning = send('return-room').then(reply => { completed = true; return reply; });
  await settle();
  assert.equal(calls.flushes, 1);
  assert.deepEqual(written.get(path), Uint8Array.of(1, 2, 3));
  draw('playing');
  await settle();
  assert.equal(completed, false);
  assert.equal(events.some(e => e.event === 'room-menu'), false);
  draw('title');
  assert.equal((await returning).presented, true);
  assert.deepEqual(events.filter(e => e.event === 'room-menu').map(e => e.launchSerial), [7]);
  assert.deepEqual(calls.saves, [{active: true, force: true}]);
  assert.equal(calls.stops, 1);
});

test('th12 native return during launch prevents a late start or first frame', async () => {
  const {core, session, calls, events, send, draw} = await room();
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  session.launch = () => { entered.resolve(); return gate.promise; };
  const launch = send('launch', {launchSerial: 7}, false);
  await entered.promise;
  core.th12MultiplayerRoom();
  await settle();
  draw();
  gate.resolve();
  assert.match((await launch).error, /已取消/);
  draw();
  await settle();
  assert.equal(calls.starts, 0);
  assert.equal(events.some(e => e.event === 'first-frame'), false);
  assert.deepEqual(events.filter(e => e.event === 'room-menu').map(e => e.launchSerial), [7]);
});

test('th12 refuses to reuse a partially initialized module', async () => {
  const {calls, send} = await room({mountError: Error('missing native table')});
  assert.match((await send('prepare-room', {}, false)).error, /missing native table/);
  assert.match((await send('prepare-room', {}, false)).error, /重新打开/);
  assert.match((await send('launch', {}, false)).error, /重新打开/);
  assert.equal(calls.starts, 0);
});

test('th12 periodic flushes request no replay save until explicit sync', async () => {
  const {calls, send, draw} = await room();
  await send('launch');
  for (const time of [6000, 12000]) {
    draw('playing', time);
    await settle();
  }
  assert.equal(calls.flushes, 2);
  assert.deepEqual(calls.saves, []);
  await send('sync');
  assert.deepEqual(calls.saves, [{active: true, force: true}]);
});
