const assert = require('node:assert/strict');
const {readdir, readFile} = require('node:fs/promises');
const {resolve, join} = require('node:path');
const create = require(resolve(process.argv[2]));

async function copy(fs, dir, destination) {
  fs.mkdir(destination);
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    const from = join(dir, entry.name);
    const to = destination + '/' + entry.name;
    if (entry.isDirectory()) await copy(fs, from, to);
    else if (entry.isFile()) fs.writeFile(to, await readFile(from));
  }
}

(async () => {
  const core = await create();
  await copy(core.FS, process.argv[3], '/content');
  await copy(core.FS, process.argv[4], '/content/PODDUI');
  core.FS.mkdir('/user');
  core.FS.mkdir('/user/REPLAY');
  core._th03_classic_external_music(1);
  assert.equal(core._th03_classic_create(), 1);

  // Use the same command/PCM boundary as confirmed netplay audio. No game
  // inputs or effects are dispatched while checking the song-only output.
  const loadSong = 0, playSong = 1, dispatchEffect = 8;
  const musicRoom = 4, winner = 5, gameOver = 6, highScore = 8;
  function commit(commands = []) {
    const address = core._th03_classic_audio_commands();
    core.HEAPU8.set(commands.flatMap(([type, cue, parameter]) =>
      [type, cue, parameter & 255, parameter >> 8]), address);
    assert.equal(core._th03_classic_audio_commit(commands.length), 0);
    const start = core._th03_classic_audio() >>> 2;
    const frames = core._th03_classic_audio_frames();
    assert(frames > 0, 'the game audio clock still delivers PCM frames');
    return core.HEAP32.subarray(start, start + frames * 2).some(sample => sample !== 0);
  }
  const songs = [
    ...Array.from({length: 18}, (_, index) => [musicRoom, index]),
    [winner, 0], [gameOver, 0], [highScore, 0],
  ];
  for (const [cue, parameter] of songs) {
    let audibleTicks = Number(commit([[loadSong, cue, parameter], [playSong, cue, parameter]]));
    for (let tick = 0; tick < 300; tick++) audibleTicks += Number(commit());
    assert.equal(audibleTicks, 0, `native BGM leaked into game effects for cue ${cue}/${parameter}`);
  }

  let heardEffect = commit([[dispatchEffect, 0, 1]]);
  for (let tick = 0; tick < 40; tick++) heardEffect = commit() || heardEffect;
  assert(heardEffect, 'the external BGM route still permits native game effects');

  core._th03_classic_destroy();
  core._th03_classic_external_music(0);
  assert.equal(core._th03_classic_create(), 1);
  let heardMusic = commit([[loadSong, musicRoom, 0], [playSong, musicRoom, 0]]);
  for (let tick = 0; tick < 60; tick++) heardMusic = commit() || heardMusic;
  assert(heardMusic, 'the unsplit native music route still plays');
  console.log('TH03 audio separation: all 21 native song carriers silent; game effects and unsplit music audible');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
