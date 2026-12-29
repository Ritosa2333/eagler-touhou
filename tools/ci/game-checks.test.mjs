import assert from 'node:assert/strict';
import test from 'node:test';
import {selectedTests, unlistedTests} from './game-checks.mjs';
import {comparisonPorts} from '../../tests/runtime/source-suite.mjs';
import {workspaceRuns} from '../ports/shared-checks.mjs';

test('selected games run shared suites, their own cases and only their source gates', async () => {
  const selection = await selectedTests(['th09']);
  const {source} = selection;
  assert(source.includes('runtime/test-ownership.test.mjs'));
  assert(source.some(path => path.startsWith('th09/')));
  assert(!source.some(path => path.startsWith('th08/')));
  assert(!source.some(path => path.startsWith('pc98/')));
  assert(source.includes('th09/server/replay-player.test.mjs'));
  assert.deepEqual(comparisonPorts(['th09']), ['th09']);
  const tests = ['tests/th09/server/managed-touch-queue.test.mjs', 'tests/th09/web/server/managed-storage.test.mjs',
    'tests/th09/web/server/release.test.mjs', 'tests/th09/web/cpp/replay-observers.test.mjs'];
  assert.deepEqual(unlistedTests(tests, selection, [tests[1]]), tests.slice(2));
  const runs = workspaceRuns({EAGLER_PORT_CHECK_GAMES: '["th09"]'});
  assert(runs.length);
  assert(runs.every(row => row.targets.every(target => target.game === 'th09')));
  await assert.rejects(() => selectedTests([]));
  await assert.rejects(() => selectedTests(['unknown']));
});

test('deep checks follow the selected games and their shared fixtures', async () => {
  const {source} = await selectedTests(['th02', 'th05', 'th10', 'th14', 'th19', 'th128']);
  for (const path of [
    'pc98/runtime-program', 'audio/th02/native-audio', 'input/th02/hosted-touch', 'netplay/th02/native-coop-peers',
    'resources/th02/native-data', 'runtime/th05/managed-adapter', 'th10/replay-verifier/golden',
    'th10/replay-verifier/playback-validation', 'runtime/th14/frame-scheduler', 'netplay/th128/delivery/native-overlay',
  ]) assert(source.includes(path + '.test.mjs'), path);
  for (const path of ['th19/source/', 'practice/th128/']) assert(source.some(file => file.startsWith(path)), path);
  assert(!source.some(file => file.startsWith('th09/') || file.startsWith('netplay/th11/')));
  assert.deepEqual(comparisonPorts(['th09', 'th11', 'th15', 'th17']),
    ['th09', 'th11', 'th11-mp', 'th15', 'th15-mp', 'th17', 'th17-mp']);
});
