import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {multiplayerSetupWords} from '../../ports/th12-mp/src/multiplayer.mjs';

const executable = process.argv[2];
const generation = 'ba'.repeat(32);
const build = [0x89012345, 0x12345678, 0xabcdef23, 0xfedcba98];
function native(launch, reject) {
  const result = spawnSync(executable, [], {
    input: JSON.stringify({generation, build, launch}), encoding: 'utf8', timeout: 10000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, reject ? 1 : 0, result.stderr);
  if (reject) assert.match(result.stderr, reject);
  else return JSON.parse(result.stdout);
}

const code = '09876123', run = 23, client = 'client_021';
const gameplay = 'ws://127.0.0.1:1/?room=th12mp-' + code + '&run=' + run;
const room = {
  runtimeGeneration: generation, seats: [{loadout: 0}, {loadout: 5}], difficulty: 4,
  challengeMode: true, challengeKeepBullets: true, predictionReserve: 1,
};
for (const seats of [room.seats, [...room.seats, {loadout: 3}]]) {
  for (const [adonisMode, inputDelay, inputDelayAuto] of [[0, 0, false], [1, 9, false], [1, 0, true], [2, 0, false]]) {
    for (const spectator of [false, true]) {
      const seat = spectator ? null : seats.length - 1;
      const url = gameplay + (spectator ? '&spectator=' + client : '&player=' + seat);
      const actual = native({code, run, client, gameplay: url, seat, spectator,
        room: {...room, seats, adonisMode, inputDelay, inputDelayAuto}});
      const {words} = await multiplayerSetupWords({
        netplayMode: 'lan', netplayUrl: url, netplayPlayerCount: seats.length,
        netplaySpectator: spectator, netplaySpectatorId: client, netplayPlayer: seat,
        netplayDifficulty: room.difficulty, netplaySeed: Number(code) & 65535,
        netplayAdonisMode: adonisMode, netplayInputDelay: inputDelay, netplayInputDelayAuto: inputDelayAuto,
        netplayPredictionReserve: room.predictionReserve,
        netplayLoadouts: seats.map(({loadout}) => ({character: loadout >> 1, shot: loadout & 1})),
        netplayChallengeMode: true, netplayChallengeKeepBullets: true,
      }, build, webcrypto);
      assert.deepEqual(actual, words);
    }
  }
}

const player = {code, run, client, gameplay: gameplay + '&player=1', room, seat: 1};
native({...player, seat: 2}, /Invalid cooperative room parameter/);
native({...player, run: 0}, /Invalid cooperative room run/);
native({...player, room: {...room, runtimeGeneration: 'stale'}}, /prepared Runtime generation/);
for (const invalid of [
  {seats: [{loadout: 0}, {loadout: 6}]}, {predictionReserve: 0},
  {adonisMode: 1, inputDelay: 1, inputDelayAuto: true},
]) native({...player, room: {...room, ...invalid}}, /Invalid th12 room settings/);
