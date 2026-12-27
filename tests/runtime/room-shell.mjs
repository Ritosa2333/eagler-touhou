import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';

const game = process.argv[2];
const [mp] = targets({game, variant: 'multiplayer'});
const file = path => pathToFileURL(resolve(root, mp.directory, path)).href;
const url = file('web/sdl-runtime/shell.mjs');
const ready = Promise.withResolvers();
const replies = new Map();
const canvas = new EventTarget();
const window = new EventTarget();
const document = Object.assign(new EventTarget(), {hidden: false, querySelector: () => canvas});
const parent = {
  postMessage(message) {
    if (message.event === 'ready') ready.resolve();
    replies.get(message.request)?.(message);
  },
};
const location = new URL('https://test.invalid/?runtimeEpoch=8&runtimeVariant=multiplayer');
Object.assign(globalThis, {window, document, parent, location,
  indexedDB: {}, requestAnimationFrame: queueMicrotask,
  fetch: async () => Response.json({execution: {sha256: '1'.repeat(64)}})});

const keys = [], mounts = [];
const memory = new WebAssembly.Memory({initial: 1});
const core = {
  memory, allocate: () => 32, deallocate() {}, graphics_allocate: () => 32, graphics_free() {}, sdl_canvas() {},
  sdl_files_variant(mode) { return Number(mode === 1); },
  sdl_key(ptr, down) {
    const bytes = new Uint8Array(memory.buffer, ptr);
    keys.push([new TextDecoder().decode(bytes.slice(0, bytes.indexOf(0))), down]);
  },
  sdl_keys_clear() {}, sdl_loop_pause() {}, sdl_loop_start() {},
  sdl_game_open: () => 1, sdl_prepare_loading: () => 1, sdl_draw_loading: () => 1,
  sdl_prepare_total: () => 0, sdl_game_initialize: () => 1,
  sdl_room_preview: () => 1, sdl_room_preview_ready: () => 1,
};
WebAssembly.instantiateStreaming = async () => ({instance: {exports: core}});
globalThis.testModule = async options => {
  await options.instantiateWasm({}, () => {});
  return {FS: {
    mkdirTree() {}, mount(_, __, path) { mounts.push(path); },
    syncfs(_, done) { done(); }, analyzePath: () => ({exists: false}),
  }};
};

const stubs = new Map([
  ['./' + game + '-sdl.mjs', 'export default globalThis.testModule'],
  ['./startup-branding.mjs', 'export function installStartupBranding() {}'],
  ['./practice.mjs', 'export function createPractice() {}'],
  ['./practice-loader.mjs', 'export function createOptionalPractice() {}'],
  ['./adonis-calibration.mjs', 'export function createAdonisCalibration() {}'],
  ['./eagler-host.mjs', `export const bindOutsideTouches=()=>()=>{}, normalizeOptions=value=>value,
    applyTouchOptions=()=>{}, touchControls=null, suspendRuntimeAudio=null, resumeRuntimeAudio=null,
    directTouch=null, ensureSharedFontAlias=()=>{}, installResources=null, observeMusicWrites=()=>{},
    mountManagedData=()=>{}, isSupersededRuntimeError=()=>false;`],
]);
registerHooks({
  resolve(name, context, next) {
    if (context.parentURL === url) {
      if (stubs.has(name)) return {url: 'data:text/javascript,' + encodeURIComponent(stubs.get(name)), shortCircuit: true};
      if (name === './save-sync.mjs') return {url: file('../../common/browser/save-sync.mjs'), shortCircuit: true};
      if (name === './motion-replay.mjs' || name === './replay-file-policy.mjs') {
        return {url: file('portable/browser/' + name), shortCircuit: true};
      }
    }
    return next(name, context);
  },
});
await import(url);
await ready.promise;
assert.deepEqual(mounts, ['/saves' + game + '-multiplayer']);
async function send(command, fields = {}) {
  const request = String(replies.size);
  const reply = Promise.withResolvers();
  replies.set(request, reply.resolve);
  const data = {protocol: 'eagler-touhou/1', game, epoch: 8, request, command, ...fields};
  const event = Object.assign(new Event('message'), {source: parent, origin: location.origin, data});
  window.dispatchEvent(event);
  if (data.epoch !== 8) {
    await new Promise(setImmediate);
    return;
  }
  const result = await reply.promise;
  assert.equal(result.ok, true, result.error);
}
const button = {code: 'KeyZ', key: 'z', down: true};
await send('keyboard', button);
assert.deepEqual(keys, []);
await send('prepare-room');
await send('keyboard', {...button, epoch: 7});
document.hidden = true;
await send('keyboard', button);
document.hidden = false;
assert.deepEqual(keys, []);
await send('keyboard', button);
await send('keyboard', button);
await send('keyboard', {...button, down: false});
assert.deepEqual(keys, [['KeyZ', 1], ['KeyZ', 0]]);
