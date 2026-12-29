// Offline input order: world-input.json, core module, Wasm binary.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareA13Preview} from '../../../../ports/th128-mp/runtime/preview-world.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = async path => new Uint8Array(await readFile(path));

export async function loadWorldInput([pin, core, wasmPath] = process.argv.slice(2), expectedManifest) {
  if (!pin || !core || !wasmPath) throw Error('Expected world-input.json, core.mjs and core.wasm');
  const manifest = await readFile(pin);
  if (expectedManifest) assert.equal(sha(manifest), expectedManifest, 'world-input.json pin');
  const config = JSON.parse(manifest);
  const dat = await read(config.dat);
  assert.equal(sha(dat), config.datSHA256, 'original TH128 DAT');
  const wasm = await read(wasmPath);
  const paths = {...config, bullet9: config.type9, bullet32: config.type32,
    ...Object.fromEntries(Object.entries(config.bullets).map(([type, path]) => ['bullet' + type, path]))};
  const resources = {
    build: {coreSHA256: sha(wasm), resourceSHA256: config.datSHA256},
    read: key => key === 'dat' ? dat : key === 'wasm' ? wasm : read(paths[key]),
  };
  const {default: factory} = await import(pathToFileURL(resolve(core)));
  return {resources, factory, onFactory() {}, onWorldStart() {}, onTick() {}};
}

// These trajectories depend on the original case 1529 input manifest.
export function balanceInput() {
  return loadWorldInput(process.argv.slice(2), '72c4743eca36478b724d300f4f1a07419717d9a19633158b027789e4cf85588b');
}

export async function a13Fixture(input) {
  const options = input ?? await loadWorldInput();
  const {build} = options.resources;
  const counts = {instances: 0, starts: 0, ticks: 0};
  const stage = await prepareA13Preview({...options,
    onFactory() { counts.instances++; }, onWorldStart() { counts.starts++; }, onTick() { counts.ticks++; },
  });
  return {build, counts, open: (players, overrides = {}) => stage.openCoopStage({
    players, stageId: 3, difficulty: 1, mode: 'same-stage-coop', seed: 34772, rollbackWindow: 2,
    challengeMode: false, ...build, ...overrides,
  })};
}

export const row = (frame, keys) => ({frame, inputs: keys.map((held, player) => ({player, held}))});
