import assert from 'node:assert/strict';
import test from 'node:test';
import {readdirSync, readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readBlocks, selectCases} from './multiplayer/cases.mjs';

const pickup = 'm3.shared_pickup_once';

test('the two runners can select the same pickup case without losing the personal routing check', async () => {
  const options = {through: 'M9', scope: 'cumulative'};
  const native = selectCases('native', options).find(entry => entry.id === pickup);
  const browser = selectCases('browser', options).find(entry => entry.id === pickup);
  assert.ok(native.tests.includes('shared_pickup_once'));
  assert.ok(native.tests.includes('personal_power_routing'));
  for (const {file} of browser.files) {
    const scenario = await import(pathToFileURL(file));
    const stop = Error('client requested');
    await assert.rejects(scenario.run({caseId: pickup, openClient({query}) {
      assert.match(query, /(?:^|&)mp=2(?:&|$)/);
      throw stop;
    }}), error => error === stop);
  }
});

test('a request only selects registered cases in its layer and milestone', () => {
  const options = {through: 'M3', scope: 'current'};
  for (const layer of ['native', 'browser']) {
    const current = selectCases(layer, options);
    assert.ok(current.some(entry => entry.id === pickup));
    assert.ok(current.every(entry => entry.id.startsWith('m3.')));
    for (const cases of [[pickup, pickup], [pickup, 'm3.missing'], ['m2.independent_inputs_2_3']])
      assert.throws(() => selectCases(layer, {...options, cases}));
  }
  assert.throws(() => selectCases('browser', {...options, cases: ['m3.resource_all_types_caps']}));
  assert.throws(() => selectCases('native', {through: 'M7', cases: ['m7.rtc_two_three_clients']}));
});

test('movement fixtures are limited to scenarios independent of actual shots and animations', () => {
  const entries = selectCases('native', {through: 'M4', scope: 'cumulative'});
  const supportsMovement = id => entries.find(entry => entry.id === id).movementOnly;
  for (const id of [pickup, 'm3.pickup_rollback', 'm3.trance_effects', 'm4.gauge_once_thresholds'])
    assert.equal(supportsMovement(id), true, id);
  for (const id of ['m3.resource_all_types_caps', 'm3.graze_owner_generation', 'm4.team_trance_shooting_four_roles'])
    assert.equal(supportsMovement(id), false, id);
});

test('the native process must execute each requested block once with its own assertions', () => {
  const requested = ['shared_pickup_once', 'personal_power_routing'];
  const first = '# registered: shared_pickup_once\nok 1 - shared_pickup_once\n# assertions: 1\n';
  const second = '# registered: personal_power_routing\nok 2 - personal_power_routing\n# assertions: 2\n';
  assert.equal(readBlocks(first + second, requested).complete, true);
  for (const output of ['', first, first + first + second, first + second + '# registered: forgotten\n', first + second.replace(': 2', ': 0'),
    first + second.replace('ok', 'not ok'), first + second + 'ok 3 - unexpected\n# assertions: 1\n'])
    assert.equal(readBlocks(output, requested).complete, false);
});

test('each test source belongs to a scenario and every native block has a single owner', () => {
  const suites = JSON.parse(readFileSync(new URL('./multiplayer/cases.json', import.meta.url)));
  for (const [layer, rows] of Object.entries(suites)) {
    const dir = new URL('./multiplayer/' + layer + '/', import.meta.url);
    const files = readdirSync(dir, {recursive: true}).map(name => name.replaceAll('\\', '/'))
      .filter(name => layer === 'native' ? name.endsWith('_test.cpp') : name.endsWith('.mjs'));
    assert.deepEqual(new Set(files), new Set(rows.flatMap(row => row.files)));
  }
  const blocks = suites.native.flatMap(entry => entry.tests);
  assert.equal(new Set(blocks).size, blocks.length);
});
