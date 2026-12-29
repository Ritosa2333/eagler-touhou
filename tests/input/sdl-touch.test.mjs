import {test} from 'node:test';
import {checkTouch} from './check-eagler-touch.mjs';
import {checkTouchBomb} from './touch-bomb-check.mjs';

for (const port of ['th08', 'th08-mp', 'th10', 'th10-mp', 'th20']) {
  test(port + ' touch lifecycle and replay', () => checkTouch(port));
  test(port + ' deathbomb and held touch', () => checkTouchBomb(port));
}
test('th09 deathbomb and held touch', () => checkTouchBomb('th09'));
