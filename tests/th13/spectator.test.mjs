import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {parseSpectatorPlayback} from '../../launcher/src/launcher/spectator-playback.mts';
import {root, targets} from '../../tools/ports/inputs.mjs';
import {hostedRuntime} from '../runtime/hosted-runtime.mjs';

const [target] = targets({game: 'th13', variant: 'multiplayer'});
const cwd = resolve(root, target.directory);

test('th13 ships the current shared spectator bridge', () => {
  execFileSync(process.execPath, ['common/tools/sync-spectator-playback.mjs', '--check',
    resolve(cwd, 'web/sdl-runtime/shell.mjs')], {cwd: root, windowsHide: true});
});

function pack(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'spectator-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const out = resolve(dir, 'out');
  const bytes = Buffer.from('0061736d01000000', 'hex');
  writeFileSync(resolve(dir, 'th13-sdl.mjs'),
    'export default async ({onGameFrame}) => Object.assign(window.testGame, {onGameFrame});');
  writeFileSync(resolve(dir, 'th13-sdl.wasm'), bytes);
  writeFileSync(resolve(dir, 'build.json'), JSON.stringify({
    builtAt: new Date(0).toISOString(), sha256: createHash('sha256').update(bytes).digest('hex'),
  }));
  execFileSync(process.execPath, ['portable/package-eagler.mjs', ...target.recipe.build.slice(1)], {
    cwd, windowsHide: true, env: {...process.env, TH13_OUTPUT: dir, EAGLER_RUNTIME_OUTPUT: out, EAGLER_FONT_ROOT: ''},
  });
  return out;
}

test('th13 limits playback to the current spectator run and seekable frames', {timeout: 10000}, async t => {
  const out = pack(t);
  const manifest = JSON.parse(readFileSync(resolve(out, 'manifest.json')));
  assert.equal(manifest.product, 'th13mp');
  const heap = new Uint8Array(65536);
  const cString = ptr => new TextDecoder().decode(heap.subarray(ptr, heap.indexOf(0, ptr)));
  const calls = [];
  const connections = [];
  let localSeat, acceptControl = true;
  const run = 's0000000000000008_00000002';
  const report = {
    version: 1, run, revision: 1, min: 10, position: 30, edge: 90, received: 100, target: 30,
    paused: false, seeking: false, following: true, ended: false,
    nodes: [{id: 1, kind: 'stage', frame: 10, stage: 1, bossSlots: 0}],
  };
  heap.set(new TextEncoder().encode(JSON.stringify(report)), 32);
  let next = 1024;
  let lost = false, previews = 0, starts = 0;
  const game = {
    HEAPU8: heap, FS: {mkdirTree() {}, analyzePath: () => ({exists: false}), writeFile() {}},
    _th13_error: () => 16384, _th13_loop_pause() {},
    _malloc(size) { next += size; return next - size; }, _free() {},
    _eagler_room_hud_buffer: () => 8192, _th13_music_enabled() {}, _th13_always_hitbox() {},
    _th13_touch_options() {}, _th13_render_scale() {}, _th13_prepare_loading: () => 1,
    _th13_initialize: () => 1, _th13_draw_startup: () => 1, _th13_keys_clear() {},
    _th13_loop_start() { ++starts; }, _th13_loop_stop() {}, _th13_room_return: () => 1,
    _th13_room_preview() { ++previews; return 1; },
    _th13_mp_configure(ptr, count) {
      const words = new Uint32Array(heap.slice(ptr, ptr + count * 4).buffer);
      localSeat = words[2];
      return 1;
    },
    _th13_mp_spectator_connect(url, id) {
      connections.push({spectator: cString(id), url: cString(url)});
      return 1;
    },
    _th13_mp_connect(url) {
      connections.push({player: localSeat, url: cString(url)});
      return 1;
    },
    _th13_mp_start: () => 1,
    _th13_mp_spectator_state: () => 32,
    _th13_mp_spectator_control(id, action, frame) {
      calls.push([cString(id), cString(action), frame]);
      return Number(acceptControl);
    },
  };
  const {window, parent, location, events, ready, send} = hostedRuntime('th13');
  window.testGame = game;
  const canvas = Object.assign(new EventTarget(), {
    getContext: type => type === 'webgl2' ? {isContextLost: () => lost}
      : {scale() {}, fillText() {}, getImageData: () => ({data: new Uint8Array()})},
  });
  const error = {
    set textContent(value) { this.message = value; this.report = null; },
    append(report) { this.report = report; },
  };
  const button = () => Object.assign(new EventTarget(), {style: {}});
  createRequire(resolve(root, 'launcher/package.json'))('fake-indexeddb/auto');
  Object.assign(globalThis, {
    window, parent, location, visualViewport: null, addEventListener: window.addEventListener.bind(window),
    devicePixelRatio: 1,
    document: Object.assign(new EventTarget(), {
      createElement: tag => tag === 'button' ? button() : canvas,
      querySelector: selector => selector === '#error' ? error : canvas,
    }),
    screen: {width: 800, height: 600}, matchMedia: () => ({matches: false}),
    requestAnimationFrame: queueMicrotask,
    fetch: async name => name === './manifest.json' ? Response.json(manifest) : new Response(null, {status: 404}),
  });
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 1000));
  t.mock.method(globalThis, 'setInterval', () => 1);
  await import(pathToFileURL(resolve(out, 'shell.mjs')));
  await ready;
  const room = {
    netplayMode: 'lan', netplayDifficulty: 1, netplaySeed: 2, netplayPlayerCount: 2,
    netplayLoadouts: [{character: 0}, {character: 1}],
  };
  const viewerUrl = 'wss://test.invalid/?room=th13mp-0002&run=8&spectator=viewer';
  await send('configure', {music: 'none', options: {
    ...room, netplayUrl: viewerUrl, netplayPlayer: 0, netplaySpectator: true, netplaySpectatorId: 'viewer',
  }});
  await send('launch', {launchSerial: 1});
  const state = parseSpectatorPlayback(events.find(event => event.spectatorPlayback)?.spectatorPlayback);
  assert.deepEqual(state, report);
  const play = fields => send('spectator-playback', {run, ...fields});
  const fail = fields => send('spectator-playback', {run, ...fields}, false);
  await play({action: 'pause', epoch: 7});
  await play({action: 'pause'});
  await play({action: 'seek', frame: 40});
  await play({action: 'play'});
  await play({action: 'live'});
  t.mock.method(console, 'error', () => {});
  await fail({action: 'seek', frame: 9});
  await fail({action: 'seek', frame: 91});
  await fail({run: 's0000000000000007_00000002', action: 'pause'});
  acceptControl = false;
  await fail({action: 'seek', frame: 10});
  acceptControl = true;
  await play({action: 'seek', frame: 10});
  await play({action: 'seek', frame: 90});
  const departures = [];
  t.after(() => { delete globalThis.__eaglerPeerTransport; });
  globalThis.__eaglerPeerTransport = {notifyRunDeparture() { departures.push(previews); }};
  const leave = launchSerial => ({leaveRun: true, launchSerial});
  const viewerStarts = starts;
  assert.equal((await send('return-room', leave(1))).presented, true);
  assert.deepEqual(departures, []);
  assert.equal(starts, viewerStarts + 1);
  assert.equal(events.findLast(event => 'spectatorPlayback' in event)?.spectatorPlayback, null);
  await fail({action: 'play'});
  const playerUrl = 'wss://test.invalid/?room=th13mp-0002&run=9&player=1';
  await send('configure', {music: 'none', options: {
    ...room, netplayUrl: playerUrl, netplayPlayer: 1, netplaySpectator: false, netplaySpectatorId: '',
  }});
  await send('launch', {launchSerial: 2});
  assert.deepEqual(connections, [{spectator: 'viewer', url: viewerUrl}, {player: 1, url: playerUrl}]);
  await fail({action: 'play'});
  assert.deepEqual(calls, [
    [run, 'pause', 0], [run, 'seek', 40], [run, 'play', 0], [run, 'live', 0],
    [run, 'seek', 10], [run, 'seek', 10], [run, 'seek', 90],
  ]);

  // The same document has replaced a viewer with a player. A delayed
  // command from the viewer must not close the player's new transport.
  await send('launch', {launchSerial: 1});
  for (const serial of [1, undefined, '2']) {
    const stale = await send('return-room', leave(serial), false);
    assert.match(stale.error, /请求所属的对局已结束/);
  }
  assert.equal(previews, 1);
  assert.deepEqual(departures, []);
  // A game failure can arrive while the launcher saves before returning.
  const disconnect = 'TH13 gameplay transport disconnected';
  function failFrame(message) {
    heap.set(new TextEncoder().encode(message + '\0'), 16384);
    game.onGameFrame(false, 0, 0);
    assert.equal(events.at(-1).error, message);
    assert.equal(error.message, message);
    assert.match(error.report.textContent, /Download report/);
  }
  // A disconnect should survive changes to the native diagnostic text.
  globalThis.__eaglerPeerTransport.disconnected = true;
  failFrame('connection ended');
  const reportButton = error.report;
  await send('return-room', leave(1), false);
  assert.equal(error.report, reportButton);
  game._th13_room_return = () => 0;
  await send('return-room', {}, false);
  assert.equal(error.report, reportButton);
  game._th13_room_return = () => 1;
  assert.equal((await send('return-room', leave(2))).presented, true);
  assert.equal(error.message, '');
  assert.equal(error.report, null);
  await send('return-room', leave(2), false);
  assert.deepEqual(departures, [1]);

  await send('launch', {launchSerial: 3});
  assert.equal(error.message, '');
  assert.equal(error.report, null);
  globalThis.__eaglerPeerTransport.disconnected = false;
  failFrame(disconnect);
  await send('return-room');
  assert.equal(error.message, disconnect);
  assert.ok(error.report);

  await send('launch', {launchSerial: 4});
  globalThis.__eaglerPeerTransport.disconnected = true;
  failFrame(disconnect);
  // A newer diagnostic during the preview is not the ended game's notice.
  t.mock.method(globalThis, 'requestAnimationFrame', callback => queueMicrotask(() => {
    failFrame('preview draw failed');
    callback();
  }), {times: 1});
  await send('return-room');
  assert.equal(error.message, 'preview draw failed');
  assert.ok(error.report);

  // The preview can report success before webglcontextlost is dispatched.
  await send('launch', {launchSerial: 5});
  failFrame(disconnect);
  const lastReport = error.report;
  const playerStarts = starts;
  assert.equal(previews, 4);
  game._th13_room_preview = () => { ++previews; lost = true; return 1; };
  for (let i = 0; i < 2; ++i) {
    const result = await send('return-room', {}, false);
    assert.match(result.error, /图形环境失效/);
    assert.equal(previews, 5);
    assert.deepEqual(departures, [1]);
    assert.equal(starts, playerStarts);
    assert.equal(error.report, lastReport);
  }
});
