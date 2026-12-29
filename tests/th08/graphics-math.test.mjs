import test from 'node:test';
import {runCpp} from './portable-cpp.mjs';

// Camera and projection cases include the relevant translation unit directly
// so that only tests can inspect and reset the private, derived caches.
for (const [name, game] of [
  ['background-math', ['Arithmetic']],
  ['camera-cache', ['Arithmetic', 'GameMath', 'GraphicsMath']],
  ['projection-fastpath', ['Arithmetic', 'GameMath']],
]) {
  test('th08 ' + name + ' retains the original rounding and cache behavior', t =>
    runCpp(t, name, {game, flags: ['-ffp-contract=off']}));
}
