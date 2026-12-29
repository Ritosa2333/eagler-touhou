import {test} from 'vitest';
import {selectedPortGames} from '../../tools/ports/port-selection.mjs';
import {runPortTests} from '../../tools/ports/required-tests.mjs';

for (const game of selectedPortGames(['th08', 'th10', 'th20'])) {
  test(game + ' portable touch controller', () => {
    runPortTests({directory: 'ports/' + game, variant: 'normal'}, ['tests/input/sdl-touch.test.mjs'],
      game + ' touch lifecycle and replay', game + ' deathbomb and held touch');
  });
}
