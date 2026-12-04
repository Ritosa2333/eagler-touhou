const assert = require('node:assert/strict');
const {readdir, readFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');
const create = require(resolve(process.argv[2]));
const [content, ui] = process.argv.slice(3, 5);
const configPath = '/user/PODD.CFG';

async function copy(fs, directory, target) {
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const from = join(directory, entry.name), to = target + '/' + entry.name;
    if (entry.isDirectory()) {
      fs.mkdir(to);
      await copy(fs, from, to);
    } else if (entry.isFile()) {
      fs.writeFile(to, await readFile(from));
    }
  }
}

function disableReducedFlash(module) {
  const config = Buffer.from(module.FS.readFile(configPath));
  assert.equal(config.toString('ascii', 0, 8), 'T3NSET08');
  assert.ok(config[15] & 8, 'new installs start with reduced flash on');
  config[15] &= ~8;
  const digestOffset = config.length - 4;
  let hash = 2166136261;
  for (const byte of config.subarray(0, digestOffset)) hash = Math.imul(hash ^ byte, 16777619);
  config.writeUInt32LE(hash >>> 0, digestOffset);
  module.FS.writeFile(configPath, config);
}

const pixels = module => {
  const pointer = module._th03_classic_pixels();
  assert.ok(pointer);
  return Buffer.from(module.HEAPU8.buffer, pointer, 640 * 400 * 4);
};
const colorAt = (rgba, x, y) => rgba.readUInt32LE((y * 640 + x) * 4);
function dominant(rgba, left) {
  const colors = new Map();
  for (let y = 27; y < 220; y += 7) for (let x = left; x < left + 273; x += 7) {
    const color = colorAt(rgba, x, y);
    colors.set(color, (colors.get(color) ?? 0) + 1);
  }
  return [...colors.entries()].sort((a,b)=>b[1]-a[1])[0][0];
}
const commands = module => {
  const ptr = module._th03_classic_audio_commands();
  return module.HEAPU8.subarray(ptr, ptr + 4 * module._th03_classic_audio_command_count());
};
const pcm = module => {
  const ptr = module._th03_classic_audio();
  return module.HEAPU8.subarray(ptr, ptr + 8 * module._th03_classic_audio_frames());
};

(async () => {
  const [reduced, full] = await Promise.all([create(), create()]);
  for (const module of [reduced, full]) {
    const {FS} = module;
    FS.mkdir('/content');
    FS.mkdir('/user');
    FS.mkdir('/user/REPLAY');
    await copy(FS, content, '/content');
    FS.mkdir('/content/PODDUI');
    await copy(FS, ui, '/content/PODDUI');
    module._th03_classic_external_music(1);
    assert.equal(module._th03_classic_create_versus(), 1);
  }
  disableReducedFlash(full);

  function step(p1 = 0, p2 = 0) {
    for (const module of [reduced, full]) {
      assert.equal(module._th03_classic_step_pair(p1, p2, p1 | p2, 0), 0);
    }
  }
  const cases = [
    ['Reimu', 0, 74, 88, 140],
    ['Mima', 1],
    ['Marisa', 2],
    ['Ellen', 3],
    ['Kotohime', 4, 74, 117, 135],
    ['Kana', 5],
    ['Rikako', 6],
    ['Chiyuri', 7, 74, 132, 90],
    ['Yumemi', 8, 75, 132, 70],
  ];
  for (const [name, slot, start, end, stableTone] of cases) {
    for (const module of [reduced, full]) {
      module._th03_classic_destroy();
      module._th03_classic_room_seed(42);
      assert.equal(module._th03_classic_create_versus(), 1);
    }
    for (let frame = 0; frame < 500; frame++) step();
    assert.equal(reduced._th03_classic_scene(), 3);
    for (let count = 0; count < slot; count++) {
      for (let frame = 0; frame < 6; frame++) step(2);
      for (let frame = 0; frame < 24; frame++) step();
    }
    assert.equal(reduced._th03_selection_index(0), slot, name + ' is selected');
    for (let frame = 0; frame < 750 && !reduced._th03_classic_surrender_allowed(); frame++) {
      const confirm = frame % 60 < 5 ? 32 : 0;
      step(confirm, confirm);
    }
    assert.equal(reduced._th03_classic_scene(), 9);
    assert.ok(reduced._th03_classic_surrender_allowed());
    assert.equal(Buffer.compare(pixels(reduced), pixels(full)), 0, 'ordinary frames are unchanged');

    if (slot === 0) {
      let movingFrames = 0;
      for (let i = 0; i < 28; i++) {
        step(i % 4 === 0 ? 40 : 8);
        const state = reduced._th03_semantic_state_hash(), samples = reduced._th03_semantic_replay_samples();
        const phasePixels = phase => {
          const ptr = reduced._th03_classic_present(phase);
          return Buffer.from(reduced.HEAPU8.slice(ptr, ptr + 640 * 400 * 4));
        };
        const midpoint = phasePixels(128), current = phasePixels(256), previousPose = phasePixels(0);
        if(!midpoint.equals(current) && !midpoint.equals(previousPose)) movingFrames++;
        assert.equal(reduced._th03_semantic_state_hash(), state);
        assert.equal(reduced._th03_semantic_replay_samples(), samples);
      }
      assert.ok(movingFrames >= 12, `smooth motion rendered intermediate positions on ${movingFrames} frames`);
    }

    const openingBase = dominant(pixels(full), 22);
    step(16);
    const signals = [[],[]];
    const openingEnd = slot === 1 ? 80 : slot === 8 ? 64 : 63;
    let soundCues = 0, audibleFrames = 0, openingWhites = 0, lateDifferences = 0;
    for (let frame = 0; frame < 155; frame++) {
      step();
      assert.equal(reduced._th03_semantic_state_hash(), full._th03_semantic_state_hash());
      assert.equal(reduced._th03_semantic_replay_samples(), full._th03_semantic_replay_samples());
      const audio = commands(reduced);
      assert.equal(Buffer.compare(audio, commands(full)), 0, name + ' original audio commands');
      assert.equal(Buffer.compare(pcm(reduced), pcm(full)), 0, name + ' original waveform');
      for (let at = 0; at < audio.length; at += 4) {
        if (audio[at] === 8 || audio[at] === 9) soundCues++;
      }
      if (pcm(reduced).some(byte => byte !== 0)) audibleFrames++;
      const softened = pixels(reduced), authored = pixels(full);
      const difference = Buffer.compare(softened, authored);
      if (frame < openingEnd) {
        if (difference) {
          const changed = new Map();
          for (let at = 0; at < authored.length; at += 4) {
            const from = authored.readUInt32LE(at), to = softened.readUInt32LE(at);
            if (from === to) continue;
            assert.ok(!changed.has(from) || changed.get(from) === to, name + ' preserves the original effect shape');
            changed.set(from, to);
          }
          assert.equal(changed.size, 1, name + ' only the early flash palette entry changes');
          for (const [from,to] of changed) {
            const channels = [0,8,16].map(shift => (from >>> shift) & 255);
            const keep = (Math.min(...channels) / 17 - 11) / 8;
            assert.ok(keep > 0 && keep <= 0.5, name + ' only bright whites are softened');
            const expected = channels.reduce((color, ch, i) => {
              const shift = i * 8, base = (openingBase >>> shift) & 255;
              return color + (Math.round(ch * (1 - keep) + base * keep) << shift);
            }, 0xff000000);
            assert.equal(to, expected, name + ' blends opening white over the normal playfield');
            if (keep === 0.5) openingWhites++;
          }
        }
      } else if(difference) lateDifferences++;
      if(!stableTone) continue;
      for (const [index, game] of [reduced,full].entries()) {
        // The other seat isolates the full-screen tone from the caster's art.
        signals[index].push(dominant(pixels(game), 342));
      }
    }
    if ([1,2,6,7,8].includes(slot)) assert.ok(openingWhites > 0, name + ' opening pure-white frames use 50% opacity');
    assert.ok(soundCues > 0 && audibleFrames > 0, name + ' played original sound effects');
    assert.ok(lateDifferences > 0, name + ' late compositing is active');
    if (stableTone) {
      const base = signals[0][0];
      const expected = [0, 8, 16].reduce((color, shift) => {
        const channel = ((base >>> shift) & 255) / 17;
        const toned = stableTone < 100 ? Math.floor(channel * stableTone / 100) :
          15 - Math.floor((15 - channel) * (200 - stableTone) / 100);
        return color + (Math.round(17 * (channel + toned) / 2) << shift);
      }, 0xff000000);
      assert.ok(new Set(signals[1].slice(start, end)).size > 1, name + ' originally flashes on the opposite seat');
      assert.deepEqual([...new Set(signals[0].slice(start, end))], [expected], name + ' steady tone at 50%');
    }
    console.log(`${name} bomb: ${openingWhites} opening frames at 50%, ${lateDifferences} late frames recomposited; unchanged audio (${soundCues} cues), state and replay`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
