// Match the public URLs for the current normal and multiplayer generations,
// including a site mounted under a path. No implicit production endpoint.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PRODUCT_GAMES, sdlProgramFiles } from '../../common/contracts/product-catalog.mjs';
import { verifyReleaseManifest } from '../../launcher/lib/release-manifest.mjs';
import { verifyRuntimePublication } from '../../launcher/lib/runtime-generations.mjs';
import { verifyRuntimeProgram } from '../../launcher/lib/runtime-release.mjs';
import {
  parseRuntimeGenerationPath,
  RUNTIME_GENERATION_FILE,
  RUNTIME_MANIFEST_FILE,
} from '../../launcher/lib/contracts/runtime-generations.mjs';

const [site, url] = process.argv.slice(2);
assert(site && url, 'Usage: node tests/runtime/check-public-launcher.mjs SITE_DIRECTORY BASE_URL');
const base = new URL(url.endsWith('/') ? url : url + '/');
const { files } = await verifyReleaseManifest(site);
const inventory = new Map(files.map((file) => [file.path, file]));
const host = JSON.parse(await readFile(resolve(site, 'site-manifest.json'), 'utf8'));
const { groups } = await verifyRuntimePublication(site, host);
const paths = new Set([
  'index.html',
  'site-manifest.json',
  'host-manifest.json',
  'release-catalog.json',
  'app-shell-sw.js',
  RUNTIME_MANIFEST_FILE,
]);
const selected = Object.keys(host.games).filter((game) => PRODUCT_GAMES[game]?.sdlProgram);
assert(selected.length, 'The site has no supported SDL game');
for (const game of selected) {
  const entry = host.games[game];
  const descriptor = 'packages/' + game + '/package.json';
  if (inventory.has(descriptor)) paths.add(descriptor);
  for (const [variant, runtime] of [
    ['normal', entry.runtime],
    ['multiplayer', entry.multiplayerRuntime],
  ]) {
    const path = new URL(runtime, 'https://runtime.invalid/').pathname.slice(1);
    const { root, generation } = parseRuntimeGenerationPath(path);
    const current = groups.find((group) => group.root === root)?.current;
    assert.equal(current?.generation, generation, game + '/' + variant + ': wrong generation');
    const directory = root + generation + '/';
    const files = Object.fromEntries(current.files.map((file) => [file.path, file]));
    const { loader, wasm } = sdlProgramFiles(game, (name) => Object.hasOwn(files, name));
    await verifyRuntimeProgram(resolve(site, directory), game, variant, files);
    for (const name of [RUNTIME_GENERATION_FILE, current.entry, 'manifest.json', 'shell.mjs', loader, wasm])
      paths.add(directory + name);
  }
}
for (const path of paths) {
  const expected = inventory.get(path);
  assert(expected, 'Missing release identity for ' + path);
  const response = await fetch(new URL(path, base), { cache: 'no-store', signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 200, path + ': HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, expected.bytes, path + ': public size differs from release');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, expected.sha256, path + ': public bytes differ from release');
  console.log(JSON.stringify({ path, status: response.status, bytes: bytes.length, sha256 }));
}
