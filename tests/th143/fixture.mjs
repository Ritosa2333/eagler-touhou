import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = resolve(import.meta.dirname, '../..');
const owner = resolve(process.argv[2]);
createRequire(resolve(root, 'launcher/package.json'))('fake-indexeddb/auto');

const {encodeScore} = await import(pathToFileURL(resolve(owner, 'web/score-codec.mjs')));
const memory = new Int32Array(96);
const screen = memory.subarray(0, 24), stageUI = memory.subarray(40, 51), sounds = memory.subarray(72);
const held = [], moves = [], starts = [];
let pending = 0;
const {promise: decoding, resolve: decoderEntered} = Promise.withResolvers();
const runtime = {
  HEAP32: memory, HEAPF32: new Float32Array(memory.buffer),
  _boot_state: () => screen.byteOffset, _stage_state: () => 96, _stage_ui_state: () => stageUI.byteOffset,
  _stage_preview_state: () => 224, _boot_replay_save_state: () => 256,
  _boot_commands: () => 0, _boot_draw_buffer: () => 0, _stage_replay_mode: () => 0, _stage_replay_frame: () => 0,
  _stage_seed() {}, _thprac_blur() {}, _boot_progress_migrate() {}, _boot_progress_clock() {}, _boot_progress_size: () => 0,
  _boot_progress_revision: () => 0, _boot_progress_state: () => 0, _boot_replay_ready() {}, _boot_start() {},
  _boot_resources_ready() {}, _boot_fps() {}, _stage_replay_clock() {}, _stage_replay_fps() {}, _boot_step() {},
  _stage_input(bits) {held.push(bits);},
  _stage_host_motion(x, y, mode) {if (mode >= 0) moves.push([x, y, mode]);},
  _boot_sound_count: () => pending, _boot_sound_consume() {pending = 0;}, _boot_sound_buffer: () => sounds.byteOffset,
};
screen[0] = 11;

const identity = {protocol: 'eagler-touhou/1', game: 'th143', epoch: 15};
const location = new URL('https://game.invalid/?runtimeEpoch=15&managedData=1&gameGeneration=test');
const events = new EventTarget(), messages = [], replies = new Map(), accepted = new Set();
const canvas = Object.assign(new EventTarget(), {
  dataset: {}, draws: 0, focus() {}, getBoundingClientRect: () => ({left: 0, top: 0, width: 640, height: 480}),
});
const parent = {
  postMessage(message, origin) {
    assert.equal(origin, location.origin);
    messages.push({...message, draws: canvas.draws});
    replies.get(message.request)?.(message);
  },
  __eaglerPrepareManagedRuntimeDataV1: () => new Uint8Array(16),
};
const node = () => ({connect() {}, disconnect() {}, gain: {setTargetAtTime() {}}});
let next, frame = 0;
function tick(ms = ++frame * 1000 / 60) {next(ms);}
Object.assign(globalThis, {
  window: globalThis, parent, location, innerWidth: 640, innerHeight: 480, runtime,
  document: Object.assign(new EventTarget(), {hidden: false, querySelector: () => canvas}),
  addEventListener: events.addEventListener.bind(events),
  fetch: async () => new Response(new Uint8Array(8)),
  requestAnimationFrame(callback) {next = callback;}, setInterval() {},
  Worker: class {
    postMessage({id, type}) {
      const assets = {
        open: {entries: 0, declarations: [], descriptors: [], music: [{commentKeys: [], file: 'test.wav', audio: {}}]},
        sounds: [['se_select00.wav', {channelCount: 1, frameCount: 20, sampleRate: 8000, channels: [new Float32Array(20)]}]],
        'score-encode': type === 'score-encode' && encodeScore(),
      };
      assert.ok(Object.hasOwn(assets, type), type);
      this.onmessage({data: {id, result: assets[type]}});
    }
  },
  AudioContext: class {
    state = 'running'; currentTime = 0; destination = {}; resume() {} suspend() {}
    createGain = node; createChannelMerger = node;
    decodeAudioData() {decoderEntered(); return new Promise(() => {});}
    createBuffer(numberOfChannels) {return {numberOfChannels, copyToChannel() {}};}
    createBufferSource() {return {...node(), start() {starts.push(frame);}, stop() {}};}
  },
});

const stage = mkdtempSync(resolve(tmpdir(), 'th143-host-'));
try {
  const web = resolve(stage, 'web');
  mkdirSync(resolve(stage, 'tools'));
  const prepare = resolve(stage, 'tools/prepare-shell.mjs');
  copyFileSync(resolve(owner, 'tools/prepare-shell.mjs'), prepare);
  process.env.EAGLER_COMMON_ROOT = resolve(root, 'common');
  await import(pathToFileURL(prepare));
  copyFileSync(resolve(owner, 'package.json'), resolve(stage, 'package.json'));
  const substitutes = {
    'runtime.mjs': 'export default () => globalThis.runtime',
    'renderer.mjs': 'export const createRenderer = canvas => ({draw() {return ++canvas.draws;}})',
    'original-code.mjs': 'export const bankList = [], eclFormats = {}',
  };
  for (const name of readdirSync(resolve(owner, 'web'))) {
    if (/\.m?js$/.test(name) && !Object.hasOwn(substitutes, name)) {
      copyFileSync(resolve(owner, 'web', name), resolve(web, name));
    }
  }
  for (const [name, source] of Object.entries(substitutes)) writeFileSync(resolve(web, name), source);
  await import(pathToFileURL(resolve(web, 'shell.mjs')));
} finally {
  rmSync(stage, {recursive: true, force: true});
}

function send(data, source = parent, origin = location.origin) {
  events.dispatchEvent(Object.assign(new Event('message'), {source, origin, data: {...identity, ...data}}));
}
let serial = 0;
async function command(command, fields = {}, ok = true) {
  const request = String(++serial);
  const {promise, resolve} = Promise.withResolvers();
  replies.set(request, resolve);
  send({command, request, ...fields});
  const result = await promise;
  assert.equal(result.ok, ok, JSON.stringify(result));
  if (ok) accepted.add(command);
  replies.delete(request);
  return result;
}

async function launch(music = 'none') {
  await command('configure', {music, options: {touchEnabled: true, touchSensitivity: 150, oggDecodeMode: 'full'}});
  if (music === 'ogg') await transfer();
  await command('launch');
  tick();
}

async function transfer() {
  await command('resources', {resources: [{path: '/music/test.ogg', url: '/sample'}]});
}

async function touch(type, x) {
  await command('direct-touch', {type, id: 5, x: x / 640, y: 0.5});
  tick();
}

function queueSound() {
  sounds.set([1, 10, 0, 80]);
  pending = 1;
}

export {identity, location, messages, accepted, send, command, launch, transfer, tick, touch, runtime, canvas,
  stageUI, screen, held, moves, starts, decoding, queueSound, pending};
