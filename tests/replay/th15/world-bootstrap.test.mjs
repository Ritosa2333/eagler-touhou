import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {web} from '../../th15/web/target.mjs';
import {compareWorld} from './world-comparison.mjs';

const demos = [
  {stage:3, character:1, frames:7339},
  {stage:2, character:0, frames:6620},
  {stage:1, character:2, frames:6269},
];
test('Compare the full stored demo against the original game', async () => {
  const index = Number(process.env.TH15_WORLD_DEMO || 0);
  assert.ok(demos[index], 'Original demo index must be 0..2');
  const spec = {...demos[index], demo:true, difficulty:1};
  await compareWorld(spec, resolve(web,'reference/assets/demo' + index + '.rpy'), index);
});
