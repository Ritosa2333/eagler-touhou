import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {covers, frontendImports, sparseLists, sourceRecipes} from './workflow-sparse-inputs.mjs';
const root = resolve(import.meta.dirname, '../..');
const read = path => readFile(resolve(root, path), 'utf8');
const workspace = JSON.parse(await read('launcher/config/workspace.json'));
const builds = JSON.parse(await read('launcher/config/runtime-builds.json'));

test('frontend jobs check out the shared assets the launcher imports', async () => {
  const assets = await frontendImports(root);
  assert(assets.includes('native/assets/touch_layout_catalog.json'));
  for (const file of ['.github/workflows/ci.yml', '.github/workflows/launcher-deploy.yml']) {
    const list = sparseLists(await read(file)).find(list => list.job === 'frontend');
    for (const asset of assets) assert(covers(list.patterns, asset), file + ' frontend omits ' + asset);
  }
  const before = sparseLists(await read('.github/workflows/ci.yml')).find(list => list.job === 'frontend');
  assert(!covers(before.patterns.filter(pattern => pattern !== 'native/assets'), 'native/assets/touch_layout_catalog.json'));
});

test('the runtime job checks out every workspace input of each source-built runtime', async () => {
  const list = sparseLists(await read('.github/workflows/launcher-deploy.yml')).find(list => list.job === 'runtime');
  const recipes = sourceRecipes(builds, workspace);
  let checked = 0;
  for (const {name, game, inputs} of recipes) {
    const patterns = list.patterns.map(pattern => pattern.replaceAll('${{ matrix.game }}', game));
    for (const input of inputs) {
      assert(covers(patterns, input), name + ' omits ' + input);
      checked++;
    }
  }
  assert(checked >= 12);
});
