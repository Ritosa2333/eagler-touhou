import {sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';
import {hostedRuntime} from './hosted-runtime.mjs';

const game = process.argv[2];
const [mp] = targets({game, variant: 'multiplayer'});
const file = path => pathToFileURL(resolve(root, mp.directory, path)).href;
const url = file('web/sdl-runtime/shell.mjs');
const {window, parent, location, ready, send: submit} = hostedRuntime(game);
const replies = [], accepted = [];
async function send(...args) {
  const response = await submit(...args);
  if (response) accepted.push(response.request);
}
const post = parent.postMessage;
parent.postMessage = (message, origin) => {
  if ('request' in message) replies.push({request: message.request, epoch: message.epoch, origin});
  post(message);
};
const canvas = Object.assign(new EventTarget(), {getContext: () => null});
const document = Object.assign(new EventTarget(), {hidden: false, querySelector: () => canvas});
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
  return {IDBFS: {}, FS: {
    mkdirTree() {}, mount(_, __, path) { mounts.push(path); },
    syncfs(_, done) { done(); }, analyzePath: () => ({exists: false}),
  }};
};

const stubs = new Map([
  ['./' + sdlProgramFiles(game).loader, 'export default globalThis.testModule'],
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
      if (['./save-sync.mjs', './runtime-inbox.mjs', './webgl-presentation.mjs'].includes(name)) {
        return {url: file('../../common/browser/' + name), shortCircuit: true};
      }
      if (name === './motion-replay.mjs' || name === './replay-file-policy.mjs') {
        return {url: file('portable/browser/' + name), shortCircuit: true};
      }
    }
    return next(name, context);
  },
});
await import(url);
await ready;
assert.deepEqual(mounts, ['/saves' + game + '-multiplayer']);
const button = {code: 'KeyZ', key: 'z', down: true};
await send('keyboard', button);
assert.deepEqual(keys, []);
await send('prepare-room', {epoch: 7});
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
assert.deepEqual(replies, accepted.map(request => ({
  request, epoch: Number(location.searchParams.get('runtimeEpoch')), origin: location.origin,
})));
