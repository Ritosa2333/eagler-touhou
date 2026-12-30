const assert = require('node:assert/strict');
const {readdir, readFile} = require('node:fs/promises');
const {resolve, join} = require('node:path');
const create = require(resolve(process.argv[2]));

async function copy(fs, directory, target) {
  fs.mkdirTree(target);
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const from = join(directory, entry.name), to = target + '/' + entry.name;
    if (entry.isDirectory()) await copy(fs, from, to);
    else if (entry.isFile()) fs.writeFile(to, await readFile(from));
  }
}

async function checkRoster(label, count, {room, code, saved, legacyReplay} = {}) {
  const game = await create();
  const score = '/user/YUME.NEW.NEM';
  game.FS.mkdirTree('/user/REPLAY');
  await copy(game.FS, process.argv[3], '/content');
  await copy(game.FS, process.argv[4], '/content/PODDUI');
  if (saved) game.FS.writeFile(score, saved);
  game._th03_classic_external_music(1);
  assert.equal(room ? game._th03_classic_create_versus() : game._th03_classic_create(legacyReplay ? 1 : 0), 1);
  function step(input, frames) {
    for (let i = 0; i < frames; i++) assert.equal(game._th03_classic_step_pair(input, 0, input, 0), 0);
  }
  function press(input) {
    step(input, 5);
    step(0, 25);
  }
  if (!room) {
    if (!legacyReplay) game._th03_classic_live_navigation();
    step(0, 270);
    press(32);
    step(0, 45);
    if (code) for (const key of [4, 8, 4, 8]) {
      step(key, 1);
      step(0, 10);
    }
    press(32);
  }
  step(0, 110);
  assert.equal(game._th03_classic_scene(), 3, label);
  const rows = [game._th03_selection_index(0)];
  for (let i = 0; i < count; i++) {
    press(2);
    rows.push(game._th03_selection_index(0));
  }
  assert.deepEqual(rows, [...Array(count).keys(), 0], label);
  const bytes = game.FS.readFile(score);
  game._th03_classic_destroy();
  console.log('PASS', label, rows.join(' '));
  return bytes;
}

(async () => {
  const locked = await checkRoster('Fresh solo', 7);
  const saved = await checkRoster('Title code', 9, {saved: locked, code: true});
  await checkRoster('Reopened solo', 9, {saved});
  await checkRoster('Legacy solo replay', 9, {legacyReplay: true});
  await checkRoster('Room', 9, {room: true});
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

