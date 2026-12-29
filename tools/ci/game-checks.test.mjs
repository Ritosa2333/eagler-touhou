import assert from 'node:assert/strict';
import test from 'node:test';
import {selectedTests, unlistedTests} from './game-checks.mjs';
import {workspaceRuns} from '../ports/shared-checks.mjs';

test('selected games run shared suites, their own cases and only their source gates', () => {
  const {suites, required} = selectedTests(['th09']);
  assert(suites.includes('tests/runtime/test-ownership.test.mjs'));
  assert(suites.some(path => path.startsWith('tests/th09/')));
  assert(!suites.some(path => path.startsWith('tests/th08/')));
  assert(required.includes('tests/th09/server'));
  const tests = ['tests/th09/server/managed-touch-queue.test.mjs', 'tests/th09/web/server/managed-storage.test.mjs',
    'tests/th09/web/server/release.test.mjs', 'tests/th09/web/cpp/replay-observers.test.mjs'];
  assert.deepEqual(unlistedTests(tests, {suites, required}, [tests[1]]), tests.slice(2));
  const runs = workspaceRuns({EAGLER_PORT_CHECK_GAMES: '["th09"]'});
  assert(runs.length);
  assert(runs.every(row => row.targets.every(target => target.game === 'th09')));
  assert.throws(() => selectedTests([]));
  assert.throws(() => selectedTests(['unknown']));
});
