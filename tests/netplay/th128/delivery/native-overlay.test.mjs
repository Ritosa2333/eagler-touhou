import test from 'node:test';
import {compileNative} from '../../../th128/native.mjs';
import {projectedCore} from '../world/projected-core.mjs';

test('cooperative overlay compiles against the current ordinary core and preserves freeze rewards', t => {
  compileNative([new URL('../world/freeze-reward.cpp', import.meta.url), 'src/game/PerfectHud.cpp'], undefined,
    {...projectedCore(t), flags: ['-fsyntax-only']});
});
