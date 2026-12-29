import {join} from 'node:path';
import test from 'node:test';
import {cpp, common, runCpp, sdk} from './portable-cpp.mjs';

test('th08 three-seat rescue, gift priority and full-party retry', t => runCpp(t, 'cooperative-lifecycle', {
  game: ['Arithmetic', 'GameValues', 'Rng'],
  sources: [join(cpp, 'multiplayer/CooperativeLifecycle.cpp'), join(cpp, 'multiplayer/PlayerResources.cpp'),
    join(common, 'core/netplay/RollbackJournal.cpp')],
}));

test('th08 overflow transfers pickup, sound and Replay credit to the recipient', t => runCpp(t, 'item-overflow', {
  game: ['Arithmetic', 'Timer', 'GameMath', 'ItemUpdate'],
}));

test('th08 shared score and isolated player stocks survive rebinding', t => runCpp(t, 'player-resources', {
  game: ['Arithmetic', 'GameGauge', 'GameValues', 'Rng'],
  sources: [join(cpp, 'multiplayer/PlayerResources.cpp')],
  flags: sdk ? ['-Wall', '-Wextra', '-Werror'] : [],
}));

test('th08 multiplayer damage, attribution and boss protection', t => runCpp(t, 'enemy-multiplayer-damage', {
  game: ['Arithmetic', 'GameValues', 'Rng', 'EnemyContact', 'EnemyDamage'],
}));

for (const multiplayer of [false, true]) {
  const mode = multiplayer ? 'multiplayer' : 'singleplayer';
  test(`th08 ${mode} death, bomb stock and Power drops`, t => runCpp(t, 'player-life-rules', {
    multiplayer, game: ['Arithmetic', 'Timer', 'PlayerLife'],
  }));
  test(`th08 ${mode} Last Spell termination across all loadouts`, t => runCpp(t, 'last-spell-termination', {
    multiplayer, game: ['Arithmetic', 'Timer', 'PlayerLife', 'PlayerBomb'],
  }));
}
