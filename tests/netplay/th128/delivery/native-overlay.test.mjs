import assert from 'node:assert/strict';
import test from 'node:test';
import {compileNative} from '../../../th128/native.mjs';
import {projectedCore} from '../world/projected-core.mjs';

test('cooperative overlay compiles against the current ordinary core and preserves freeze rewards', t => {
  const projection = projectedCore(t);
  for (const unit of ['src/runtime/WorldExports.cpp', 'src/game/PerfectHud.cpp'])
    assert.ok(projection.patchedUnits.includes(unit), unit);
  compileNative([new URL('../world/freeze-reward.cpp', import.meta.url), 'src/game/PerfectHud.cpp'], undefined,
    {...projection, flags: ['-fsyntax-only']});
});
