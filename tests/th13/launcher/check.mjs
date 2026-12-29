// Both native modes consume TH13PK01. Generate the fixture using the launcher's
// shard boundaries, then compare the MP wire words against the Web entry point.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, webcrypto} from 'node:crypto';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TH13_DATA_SCHEMA, TH13_DATA_MAGIC, th13MusicRanges} from '../../../launcher/lib/th13-content-layout.mjs';
import {runtimeAssets, audioAssets} from '../../../ports/th13/web/sdl-runtime/runtime-assets.mjs';

const [executable, product, ...emulator] = process.argv.slice(2);
const [command, ...prefix] = [...emulator, executable];
function check(args, expected, input = undefined) {
  const result = spawnSync(command, [...prefix, ...args], {input, encoding: 'utf8', timeout: 10000});
  if (result.error) throw result.error;
  assert.equal(result.status, expected instanceof RegExp ? 1 : 0, result.stderr);
  if (expected instanceof RegExp) assert.match(result.stderr, expected);
  else if (expected !== null) assert.equal(result.stdout, expected);
  return result.stdout;
}

const makeShards = text => th13MusicRanges(text.length).map(({name, start, end}) => [name, text.slice(start, end)]);
const embedded = 'OggS-12345678901234567890123456789012345';
const external = 'OggS-00000000000000000000000000000000000';
const base = [...runtimeAssets, ...audioAssets].map(name => [name, 'fixture-' + name]);
const packaged = [...base, ...makeShards(embedded).reverse()];
function archive(sources, alter = () => {}) {
  const files = [];
  let offset = 0;
  for (const [name, bytes] of sources) {
    files.push({path: 'assets/' + name, offset, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex')});
    offset += bytes.length;
  }
  alter(files);
  const manifest = Buffer.from(JSON.stringify({schema: TH13_DATA_SCHEMA, game: 'th13', files}));
  const header = Buffer.alloc(12);
  header.write(TH13_DATA_MAGIC);
  header.writeUInt32LE(manifest.length, 8);
  return Buffer.concat([header, manifest, ...sources.map(([, bytes]) => Buffer.from(bytes))]);
}

const directory = mkdtempSync(join(tmpdir(), 'th13-content-'));
try {
  const data = join(directory, 'th13.data');
  const test = (body, expected) => { writeFileSync(data, body); check([data], expected); };
  const good = archive(packaged);
  test(good, 'fixture-title.anm' + embedded);
  // A player can import the retail DAT without a soundtrack.
  const pulse = Buffer.alloc(108);
  pulse.write('RIFF');
  pulse.writeUInt32LE(pulse.length - 8, 4);
  pulse.write('WAVEfmt ', 8);
  pulse.writeUInt32LE(16, 16);
  pulse.writeUInt16LE(1, 20); // PCM
  pulse.writeUInt16LE(1, 22); // mono
  pulse.writeUInt32LE(44100, 24);
  pulse.writeUInt32LE(88200, 28);
  pulse.writeUInt16LE(2, 32);
  pulse.writeUInt16LE(16, 34);
  pulse.write('data', 36);
  pulse.writeUInt32LE(pulse.length - 44, 40);
  pulse.writeInt16LE(30000, 44);
  test(archive(base.map(([name, bytes]) => [name, name.endsWith('.wav') ? pulse : bytes])), 'fixture-title.anm');
  test(archive([...base, ['thbgm.ogg', embedded]]), 'fixture-title.anm' + embedded);
  test(archive(packaged, files => files[0].offset++), /extent/);
  test(archive(packaged, files => files[0].bytes = Number.MAX_SAFE_INTEGER), /extent/);
  test(archive(packaged, files => files[0].sha256 = '0'.repeat(64)), /digest/);
  test(archive(packaged, files => files[0].path = 'assets/../title.anm'), /asset name/);
  test(archive([...packaged, packaged[0]]), /asset name/);
  test(archive(packaged.slice(0, -1)), /incomplete/);
  test(archive([...packaged, ['thbgm.ogg', embedded]]), /duplicate/);
  test(good.subarray(0, good.length - 1), /extent/);
  test(Buffer.concat([good, Buffer.from('extra')]), /trailing/);
  for (const asset of ['thbgm.fmt', 'sig.anm', 'help_08.png', 'e12.msg', 'pl03a.sht', 'st07menm.anm'])
    test(archive(packaged.filter(([name]) => name !== asset)), new RegExp('missing ' + asset));
  test(archive([...base, ...makeShards('BAD!' + embedded.slice(4))]), /Vorbis/);
  writeFileSync(data, good);
  for (const [name, bytes] of makeShards(external)) writeFileSync(join(directory, name), bytes);
  check([data, directory], 'fixture-title.anm' + external);
  writeFileSync(data, archive(base));
  check([data, directory], 'fixture-title.anm' + external);
  writeFileSync(join(directory, 'thbgm-p03.part'), 'x');
  check([data, directory], /shard length/);
  writeFileSync(join(directory, 'thbgm.ogg'), external);
  check([data, directory], 'fixture-title.anm' + external);
} finally {
  rmSync(directory, {recursive: true, force: true});
}

if (product === 'th13-mp') {
  const {multiplayerSetupWords} = await import('../../../ports/th13-mp/web/sdl-runtime/multiplayer.mjs');
  const client = 'local-test-seat';
  const build = [0xfedcba98, 0x12345678, 0, 7];
  for (const count of [2, 3]) for (const mode of [0, 1, 2]) for (const spectator of [false, true]) {
    const code = '67019', run = 7;
    const gameplay = 'ws://127.0.0.1/?room=th13mp-' + code + '&run=' + run;
    const seats = [3, 0, 2].slice(0, count).map(loadout => ({loadout}));
    const inputDelay = mode === 1 ? 3 : 0;
    const launch = {client, seat: count - 1, code, run, spectator, gameplay, room: {
      seats, runtimeGeneration: 'a'.repeat(64), difficulty: 2, adonisMode: mode, inputDelay,
      predictionReserve: 1, challengeMode: true, challengeKeepBullets: true,
    }};
    const expected = await multiplayerSetupWords({
      netplayMode: 'lan', netplayUrl: gameplay, netplayPlayerCount: count, netplayPlayer: launch.seat,
      netplayDifficulty: 2, netplaySeed: Number(code) & 65535, netplayAdonisMode: mode,
      netplayInputDelay: inputDelay, netplayPredictionReserve: 1, netplaySpectator: spectator,
      netplaySpectatorId: client, netplayChallengeMode: true, netplayChallengeKeepBullets: true,
      netplayLoadouts: seats.map(({loadout}) => ({character: loadout})),
    }, build, webcrypto);
    const actual = JSON.parse(check(['--room'], null, JSON.stringify(launch)));
    assert.deepEqual(actual.setup, expected.words);
    assert.equal(actual.spectator, spectator ? client : '');
    assert.equal(actual.relay, gameplay);
    assert.equal(actual.lobbyClientId, client);
    assert.equal(actual.run, run);
    launch.room.runtimeGeneration = 'b'.repeat(64);
    check(['--room'], /Runtime generation/, JSON.stringify(launch));
  }
}
