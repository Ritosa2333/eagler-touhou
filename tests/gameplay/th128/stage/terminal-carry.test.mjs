import {compileWasm, runWasm, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('second-stage to terminal carry identity only accepts the exact target', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'terminal-carry.cpp'), 'src/game/StageSessionIdentity.cpp', 'src/game/RouteHandoffRules.cpp'], [...warnings, '-fexceptions']);
  const run = runWasm(output);

  assert.equal(run.trim(), 'terminal carry identity checks passed');
});
