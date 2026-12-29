import test from 'node:test';
import assert from 'node:assert/strict';
import { createThprac128Session } from '../../../ports/th128/site/runtime/thprac128.mjs';
import { launchWorld } from './world-launch.mjs';

test('owned EX recorder does not confer permanent protection', async () => {
  const ex = await launchWorld({ extra: true });
  await ex.finished;
  assert.deepEqual(ex.calls, [['extra'], ['context', 1, 0, 120, 0, 0, 0, 0, 0, 0]]);
  const practice = await launchWorld({ thprac: createThprac128Session({ section: 5, perfect_freeze: 30000 }, 1) });
  await practice.finished;
  assert.deepEqual(practice.calls, [['practice'], ['context', 1, 0, 120, 0, 0, 0, 0, 0, 30000]]);
});
