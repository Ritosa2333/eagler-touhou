import {resolve} from 'node:path';
import {test} from 'node:test';
import {checkTouch} from './check-eagler-touch.mjs';
import {runInputCase} from './portable-cpp.mjs';
import {checkTouchBomb} from './touch-bomb-check.mjs';

for (const port of ['th08', 'th08-mp', 'th10', 'th10-mp', 'th20']) {
  test(port + ' touch lifecycle and replay', () => checkTouch(port));
  test(port + ' deathbomb and held touch', () => checkTouchBomb(port));
}
test('th09 deathbomb and held touch', () => checkTouchBomb('th09'));

for (const port of ['th11', 'th11-mp', 'th20']) {
  test(port + ' cancelled second finger preserves the drag without arming a bomb', () =>
    runInputCase(port, resolve(import.meta.dirname, 'touch-cancel-pointer.cpp')));
}

for (const game of ['th15', 'th17']) {
  const port = game + '-mp';
  test(port + ' replay menu drops stale taps and keeps swipe repeats', () => {
    const cpp = resolve(import.meta.dirname, '../../ports', port, 'web/cpp/game');
    return runInputCase(port, resolve(import.meta.dirname, 'replay-menu-touch.cpp'), [
      '-I' + cpp, '-DTH_INPUT_NAMESPACE=' + game,
      resolve(cpp, 'GameInput.cpp'), resolve(cpp, 'GameKeyboard.cpp'),
    ]);
  });
}
