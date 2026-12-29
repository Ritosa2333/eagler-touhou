import test from 'node:test';
import {runCpp, sdk} from './portable-cpp.mjs';

test('th08 proximity fade follows distance without brightening an authored sprite',
  t => runCpp(t, 'player-presentation'));

test('th08 familiar layers preserve local tint, flash and attachment visibility',
  t => runCpp(t, 'familiar-presentation', {
    game: ['Arithmetic', 'GameMath', 'Rng', 'Timer', 'AnmExecutor', 'EnemyDrawing'],
  }));

for (const multiplayer of [false, true]) {
  const mode = multiplayer ? 'multiplayer' : 'singleplayer';
  test(`th08 ${mode} effect pool and fixed slots`, t => runCpp(t, 'player-effect-slots', {
    multiplayer,
    flags: [...(sdk ? ['-Wall', '-Wextra', '-Werror'] : []), '-Wno-invalid-offsetof'],
    compileOnly: ['EffectSystem', 'EffectBomb'],
  }));
}
