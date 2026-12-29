import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {matchesBuiltCore} from '../../../ports/th128/tools/build-runtime.mjs';

export const root = resolve(import.meta.dirname, '../../../ports/th128');

export function publishedCore() {
  const build = JSON.parse(readFileSync(join(root, 'site/runtime/build.json')));
  assert.ok(matchesBuiltCore(build), 'TH128 core must match its game, sources, host inputs and build flags');
  const entry = join(root, 'site', build.entry);
  for (const [name, identity] of Object.entries(build.artifacts)) {
    const bytes = readFileSync(join(dirname(entry), name));
    assert.equal(bytes.length, identity.bytes, name);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), identity.sha256, name);
  }
  return {entry, wasm:join(dirname(entry), 'core.wasm')};
}

// Historical requests supply both files together. Never mix generations.
export async function createWorld({entry, wasm} = {}) {
  if (!entry && !wasm) ({entry, wasm} = publishedCore());
  assert.ok(entry && wasm, 'Need both the JavaScript and Wasm files for an alternate core');
  const {default: factory} = await import(pathToFileURL(entry));
  return factory({wasmBinary:readFileSync(wasm)});
}
