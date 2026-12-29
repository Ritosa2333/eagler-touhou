import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {openRuntime} from './scene-test-runtime.mjs';

const script = process.argv[2] ?? resolve(import.meta.dirname, '../../ports/th143/web/runtime.mjs');
const m = await openRuntime(resolve(script));
const menu = () => {
  const index = m._boot_state() / 4;
  return Array.from(m.HEAP32.subarray(index, index + 3));
};

m._boot_start();
assert.deepEqual(menu(), [0, 0, 0]);
m._boot_resources_ready();
for (let frame = 0; frame < 120; ++frame) m._boot_step(0);
assert.deepEqual(menu(), [2, 2, 0], 'title menu ready with the first item selected');
