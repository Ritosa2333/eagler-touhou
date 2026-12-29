import test from 'node:test';
import {runFrameTests} from './frame-driver.mjs';

for (const [game, title] of [
  ['th11', 'ports/th11-mp/web/cpp/multiplayer'],
  ['th12', 'ports/th12-mp/src/multiplayer'],
]) {
  test(game + ' waits for exact frames and commits journal effects after correction', t =>
    runFrameTests(t, {
      title, standard: game === 'th12' ? 'c++20' : 'c++17', flags: ['-D' + game.toUpperCase() + '_MULTIPLAYER=1'],
      sources: ['NetplayRuntime', 'SessionSetup', 'InputLanes'].map(name => title + '/' + name + '.cpp'),
      scenarios: ['tests/runtime/journal-frame-driver.cpp'],
    }));
}
