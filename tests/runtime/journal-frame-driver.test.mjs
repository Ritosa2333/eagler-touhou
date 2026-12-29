import test from 'node:test';
import {runFrameTests} from './frame-driver.mjs';

for (const [game, title] of [
  ['th11', 'ports/th11-mp/web/cpp/multiplayer'],
  ['th12', 'ports/th12-mp/src/multiplayer'],
]) {
  const sources = ['NetplayRuntime', 'SessionSetup', 'InputLanes'].map(name => title + '/' + name + '.cpp');
  const scenarios = ['tests/runtime/journal-frame-driver.cpp'];
  const flags = ['-D' + game.toUpperCase() + '_MULTIPLAYER=1'];
  if (game === 'th11') {
    flags.push('-DTH11_DEVELOPMENT_HARNESS=0', '-Wno-attributes');
    sources.push(title + '/ReplayArchive.cpp', title + '/../game/GameInput.cpp',
      'common/core/netplay/RollbackJournal.cpp', 'common/core/netplay/InputReplay.cpp',
      'tests/th11/network-rollback.cpp');
    scenarios.push('tests/th11/network-protocol.cpp');
  }
  test(game + ' waits for exact frames and commits journal effects after correction', t =>
    runFrameTests(t, {
      title, standard: game === 'th12' ? 'c++20' : 'c++17', flags, sources, scenarios,
    }));
}
