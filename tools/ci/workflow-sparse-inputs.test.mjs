import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {covers, frontendImports, sparseLists, sourceRecipes} from './workflow-sparse-inputs.mjs';
const root = resolve(import.meta.dirname, '../..');
const read = path => readFile(resolve(root, path), 'utf8');
const workspace = JSON.parse(await read('launcher/config/workspace.json'));
const builds = JSON.parse(await read('launcher/config/runtime-builds.json'));
const workflow = body => "name: CI\n'on':\n  push: null\njobs:\n" + body;
const parse = body => sparseLists(workflow(body)).map(list => [list.job, list.patterns]);
const checkout = value => '    - uses: actions/checkout@v7\n      with:\n        sparse-checkout: ' + value;

test('a single line value ends at its own line and keeps later steps and jobs apart', () => {
  assert.deepEqual(parse(
    '  first:\n    steps:\n' + checkout('common') +
      '\n    - run: echo one\n      working-directory: services/relay\n' +
      '  second:\n    steps:\n' + checkout('services/relay # a trailing comment') +
      '\n    - run: echo two'),
  [['first', ['common']], ['second', ['services/relay']]]);
  assert.deepEqual(parse('  last:\n    steps:\n' + checkout('common')), [['last', ['common']]]);
});

test('quoted values may span lines and keep their own escaping', () => {
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout("'launcher'")), [['a', ['launcher']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout("'services/relay\n\n          common/contracts\n\n          tools/testing'")),
    [['a', ['services/relay', 'common/contracts', 'tools/testing']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout("'common\n          contracts' # folded")), [['a', ['common contracts']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout("'it''s'")), [['a', ["it's"]]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('"native/assets"')), [['a', ['native/assets']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('"a\\"b\\\\c\\u0020d"')), [['a', ['a"b\\c d']]]);
  assert.throws(() => parse('  a:\n    steps:\n' + checkout("'launcher\n    - run: echo next")), /Unterminated/);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout("'common\n\n            deeper\n          launcher'")),
    [['a', ['common', 'deeper launcher']]]);
});

test('an empty value is no list and a tab after the key is rejected', () => {
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('|\n') + '    - run: echo next'), []);
  assert.throws(() => parse('  a:\n    steps:\n    - uses: actions/checkout@v7\n      with:\n        sparse-checkout:\tcommon\n'), /Tab/);
});

test('block values stop at the next step and drop their trailing blank lines', () => {
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('| # a comment\n            launcher\n            common\n\n            tools\n') +
      '      fetch-depth: 0\n    - run: echo next\n  b:\n    steps:\n' + checkout('|-\n            common\n\n')),
  [['a', ['launcher', 'common', 'tools']], ['b', ['common']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('>\n            launcher\n            common/contracts\n            tools')),
    [['a', ['launcher common/contracts tools']]]);
  assert.deepEqual(parse('  a:\n    steps:\n' + checkout('>\n            launcher\n              common/contracts\n            tools')),
    [['a', ['launcher', 'common/contracts', 'tools']]]);
  assert.deepEqual(sparseLists(workflow('  a:\n    steps:\n' + checkout('|\n            common\n')).replaceAll('\n', '\r\n')),
    [{job: 'a', patterns: ['common']}]);
});

test('only the sparse checkout key starts a list', () => {
  assert.deepEqual(parse(
    '  a:\n    steps:\n    - uses: actions/checkout@v7\n      with:\n        sparse-checkout-cone-mode: false\n' +
      '  b:\n    steps:\n' + checkout('common')),
  [['b', ['common']]]);
});

test('every sparse checkout list in the real workflows is read as its own value', async () => {
  for (const [file, count] of [['ci.yml', 8], ['launcher-deploy.yml', 4], ['native-ports.yml', 7]]) {
    const text = await read('.github/workflows/' + file);
    const lists = sparseLists(text);
    assert.equal(lists.length, count, file);
    assert.equal(lists.length, text.match(/^[ \t]*sparse-checkout:/gm).length, file);
    for (const list of lists) for (const pattern of list.patterns)
      assert(pattern && !/\s/.test(pattern.replaceAll(/\$\{\{[^}]*\}\}/g, '')), file + ' ' + list.job + ' reads ' + pattern);
  }
  const ci = sparseLists(await read('.github/workflows/ci.yml'));
  assert.deepEqual(ci.find(list => list.job === 'common_ci_native').patterns, ['common']);
  assert.deepEqual(ci.find(list => list.job === 'resource-router').patterns, ['services/resource-router']);
  assert.deepEqual(ci.find(list => list.job === 'relay').patterns, ['services/relay', 'common/contracts', 'tools/testing']);
  assert.deepEqual(ci.find(list => list.job === 'scope').patterns,
    ['tools/ci', 'launcher/config', 'launcher/app', 'launcher/lib', '.github/workflows']);
});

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
