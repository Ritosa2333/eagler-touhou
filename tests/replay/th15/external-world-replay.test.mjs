import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectReplay} from './inspect-replay.mjs';
import {compareWorld} from './world-comparison.mjs';

test('Compare the selected stage of an external replay against the original game', async () => {
  const path = process.env.TH15_WORLD_REPLAY;
  assert.ok(path, 'TH15_WORLD_REPLAY is required');
  const {character,difficulty,stages} = await inspectReplay(path);
  const stage = Number(process.env.TH15_WORLD_STAGE || 1);
  const selected = stages.find(s => s.stage === stage);
  assert.ok(selected, 'Missing replay stage ' + stage);
  await compareWorld({...selected, character, difficulty}, path,
    'external-stage-' + stage + (process.env.TH15_WORLD_NATIVE_DRAW ? '-draw' : ''));
});
