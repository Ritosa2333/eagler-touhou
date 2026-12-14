import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const [program, module, product] = process.argv.slice(2);
const shots = {th11mp: 3, th12mp: 2, th15mp: 1}[product];
const chapters = product === 'th15mp';
const {multiplayerSetupWords} = await import(pathToFileURL(module).href);
const requests = [], expected = [];
const generation = 'a'.repeat(64);
const client = 'fixture_11';
function launch(count, seat, mode, automatic, challenge) {
  const spectator = seat === count;
  const code = count === 2 ? '0012' : '87654321';
  const run = 17;
  const query = new URLSearchParams({
    room: product + '-' + code, run, players: count, runtimeGeneration: generation,
    ...(spectator ? {spectator: client} : {player: seat}),
  });
  return {
    code, run, client, spectator, seat: spectator ? 0 : seat,
    gameplay: 'wss://example.invalid/game?' + query,
    room: {
      ...(spectator && {spectatorCount: 2}),
      runtimeGeneration: generation, difficulty: 4, adonisMode: mode,
      inputDelay: mode && !automatic ? 9 : 0, inputDelayAuto: automatic,
      predictionReserve: 2, challengeMode: challenge > 0, challengeKeepBullets: challenge === 3,
      ...(chapters && challenge === 3 && {chapterThreshold: 2500000}),
      seats: [chapters ? 3 : 5, 0, 2].slice(0, count).map(loadout => ({loadout})),
    },
  };
}

for (const count of [2, 3]) for (let seat = 0; seat <= count; seat++) {
  for (const mode of [0, 1, 2]) for (const automatic of mode ? [true, false] : [false]) {
    for (const challenge of [0, 1, 3]) {
      const data = launch(count, seat, mode, automatic, challenge);
      const {room} = data;
      const {words} = await multiplayerSetupWords({
        netplayMode: 'lan', netplayUrl: data.gameplay, netplayPlayerCount: count,
        netplayPlayer: data.seat, netplaySpectator: data.spectator, netplaySpectatorId: client,
        netplaySeed: Number(data.code) & 0xffff, netplayDifficulty: room.difficulty,
        netplayAdonisMode: mode, netplayInputDelayAuto: automatic, netplayInputDelay: room.inputDelay,
        netplayPredictionReserve: room.predictionReserve, netplayChallengeMode: room.challengeMode,
        netplayChallengeKeepBullets: room.challengeKeepBullets,
        netplayChapterThreshold: room.chapterThreshold,
        netplayLoadouts: room.seats.map(({loadout}) => ({character: Math.floor(loadout / shots), shot: loadout % shots})),
      }, [1, 2, 3, 0xfedcba98], webcrypto);
      assert.equal(words.length, chapters ? 23 : 22);
      requests.push(JSON.stringify(data));
      expected.push([data.run, client, data.spectator ? client : 'player', room.spectatorCount ?? 0, ...words].join(' '));
    }
  }
}
const valid = requests.length;
for (const mutate of [
  x => x.run++, x => x.run = 0, x => x.seat = 1, x => x.spectator = true,
  x => x.gameplay += '&player=0', x => x.gameplay += '#fragment', x => x.code = '99xx',
  x => x.room.runtimeGeneration = 'b'.repeat(64), x => x.room.seats.pop(),
  x => x.room.seats[0].loadout = 6, x => x.room.difficulty = 1.5, x => x.room.adonisMode = 3,
  x => x.room.inputDelay = 4294967296, x => x.room.inputDelayAuto = true,
  x => x.room.challengeKeepBullets = true, x => x.room.predictionReserve = 0,
  ...(chapters ? [0, 499999, 500001, 5250000, '500000'].map(value => x => x.room.chapterThreshold = value) : []),
  x => x.room.spectatorCount = -1,
  x => x.client = '', x => delete x.room.seats,
]) {
  const data = launch(2, 0, 1, false, 0);
  mutate(data);
  requests.push(JSON.stringify(data));
  expected.push('rejected');
}
const result = spawnSync(program, [], {input: requests.join('\n') + '\n', encoding: 'utf8'});
assert.equal(result.status, 0, String(result.error ?? result.stderr));
assert.deepEqual(result.stdout.trim().split(/\r?\n/), expected);
console.log(product, 'launcher parity:', valid, 'rooms,', requests.length - valid, 'rejections');
