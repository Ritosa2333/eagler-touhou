const assert = require('node:assert/strict');
const {readdir, readFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');
const create = require(resolve(process.argv[2]));
const [content, ui] = process.argv.slice(3, 5);
const configPath = '/user/PODD.CFG';
const flashTenths = 2;
const maxFlashDelta = Math.round(255 * flashTenths / 10);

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
function selectionCursorRow(module, seat) {
  const rgba = pixels(module), left = seat === 0 ? 240 : 368;
  for (let y = 128; y < 320; y++) {
    let count = 0;
    for (let x = left; x < left + 32; x++) {
      const offset = (y * 640 + x) * 4;
      const r = rgba[offset], g = rgba[offset + 1], b = rgba[offset + 2];
      if (seat === 0 ? r === 255 && g === 0 && b === 0 : r === 187 && g === 187 && b === 255) count++;
    }
    if (count >= 5) return Math.floor((y - 128) / 20);
  }
  return -1;
}
const blend = (base, effect, tenths) => [0, 8, 16].reduce((color, shift) => {
  const a = (base >>> shift) & 255, b = (effect >>> shift) & 255;
  return color + (Math.round((a * (10 - tenths) + b * tenths) / 10) << shift);
}, 0xff000000);
function dominant(rgba, left) {
  const colors = new Map();
  for (let y = 27; y < 220; y += 7) for (let x = left; x < left + 273; x += 7) {
    const color = colorAt(rgba, x, y);
    colors.set(color, (colors.get(color) ?? 0) + 1);
  }
  return [...colors.entries()].sort((a,b)=>b[1]-a[1])[0][0];
}
function meanLight(rgba) {
  let sum = 0, count = 0;
  for(let y=8;y<400;y+=16) for(let x=8;x<640;x+=16) {
    const at=(y*640+x)*4;
    sum+=(rgba[at]+rgba[at+1]+rgba[at+2])/3;
    count++;
  }
  return sum/count;
}
const rgbDelta = (a, b) => Math.max(...[0, 8, 16].map(shift =>
  Math.abs(((a >>> shift) & 255) - ((b >>> shift) & 255))));
function fieldJump(before, after, left) {
  let changed = 0, total = 0;
  for (let y = 16; y < 376; y += 4) for (let x = left; x < left + 273; x += 4) {
    if (rgbDelta(colorAt(before, x, y), colorAt(after, x, y)) > maxFlashDelta) changed++;
    total++;
  }
  return changed / total;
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
    assert.equal(module._th03_classic_create(), 1);
  }
  assert.ok(reduced.FS.readFile(configPath)[15] & 8, 'a fresh solo save defaults to reduced flash');
  disableReducedFlash(full);
  full._th03_classic_destroy();
  assert.equal(full._th03_classic_create(), 1);
  assert.equal(full.FS.readFile(configPath)[15] & 8, 0, 'an existing solo preference stays off');

  const nativeOptions = [reduced, full].map(module => module._th03_classic_options());
  reduced._th03_classic_reduced_flash(0);
  assert.equal(reduced._th03_classic_options(), nativeOptions[0] & ~8, 'live toggle changes only the flashing bit');
  assert.equal(full._th03_classic_options(), nativeOptions[1], 'another instance is unaffected');
  reduced._th03_classic_reduced_flash(1);
  assert.equal(reduced._th03_classic_options(), nativeOptions[0]);

  function step(p1 = 0, p2 = 0) {
    for (const module of [reduced, full]) {
      assert.equal(module._th03_classic_step_pair(p1, p2, p1 | p2, 0), 0);
    }
  }
  const title = [[],[]];
  for(let i=0;i<480;i++){
    step();
    for(const [index,module] of [reduced,full].entries()) title[index].push(meanLight(pixels(module)));
  }
  const jumps = values => values.slice(1).map((value,i)=>Math.abs(value-values[i])).filter(delta=>delta>100).length;
  assert.ok(jumps(title[1])>=16, 'original long intro contains repeated bright flashes');
  assert.ok(jumps(title[0])<=2, 'reduced flash removes the repeating title strobe');
  console.log(`Solo title: ${jumps(title[1])} large brightness jumps narrowed to ${jumps(title[0])}`);
  // With seed 42, both idle players take the same nonfatal hit. Locate its
  // first knockback tick by movement, independent of selection/intro length.
  for (const module of [reduced, full]) {
    module._th03_classic_destroy();
    module._th03_classic_room_seed(42);
    assert.equal(module._th03_classic_create_versus(), 1);
  }
  for (let i = 0; i < 750 && !full._th03_classic_surrender_allowed(); i++) {
    const confirm = i % 60 < 5 ? 32 : 0;
    step(confirm, confirm);
  }
  assert.ok(full._th03_classic_surrender_allowed());
  const startX = full._th03_classic_point_x();
  for (let i = 0; i < 1200 && full._th03_classic_point_x() === startX; i++) step();
  assert.notEqual(full._th03_classic_point_x(), startX, 'idle player was knocked back');
  for (let tick = 1; tick <= 112; tick++) {
    const original = pixels(full), filtered = pixels(reduced);
    for (const [x, y] of [[full._th03_classic_point_x(), full._th03_classic_point_y()],
                          [full._th03_classic_point_x2(), full._th03_classic_point_y2()]]) {
      let glowPixels = 0;
      for (let row = y - 14; row < y + 18; row++) {
        const offset = (row * 640 + x - 14) * 4;
        assert.ok(original.subarray(offset, offset + 128).equals(filtered.subarray(offset, offset + 128)),
          'reduced flash changed the player sprite on hit tick ' + tick);
        for (let col = x - 14; col < x + 18; col++) {
          if (colorAt(original, col, row) === 0xffee9999) glowPixels++;
        }
      }
      // Reimu's invincible cel replaces the black outlines every other page.
      assert.equal(glowPixels > 250, tick < 110 && tick % 2 === 1, 'invincibility glow on tick ' + tick);
    }
    step();
  }
  console.log('Both seats retain the original post-hit glow and recovery timing with reduced flash');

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
    ['Reimu P2', 0, undefined, undefined, undefined, 2],
    ['Reimu both seats', 0, undefined, undefined, undefined, 3],
  ];
  for (const [name, slot, start, end, stableTone, bombSeats = 1] of cases) {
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
    if (name === 'Reimu') {
      for (const seat of [0, 1]) {
        assert.equal(selectionCursorRow(reduced, seat), 0, 'cursor starts on Reimu');
        for (let frame = 0; frame < 6 && reduced._th03_selection_index(seat) === 0; frame++) {
          step(seat === 0 ? 2 : 0, seat === 1 ? 2 : 0);
        }
        assert.equal(reduced._th03_selection_index(seat), 1, 'direction is accepted');
        for (let frame = 0; frame < 3; frame++) step();
        assert.equal(selectionCursorRow(reduced, seat), 1, 'accepted direction paints on the next page flip');
        for (let frame = 0; frame < 8; frame++) step();
        for (let frame = 0; frame < 6; frame++) step(seat === 0 ? 1 : 0, seat === 1 ? 1 : 0);
        for (let frame = 0; frame < 8; frame++) step();
        assert.equal(selectionCursorRow(reduced, seat), 0, 'cursor returns to Reimu');
      }
      console.log('Versus selection: both cursors update on the next page flip');
      for (const seat of [0, 1]) {
        const x = 0, y = 399;
        const base = colorAt(pixels(full), x, y);
        assert.equal(colorAt(pixels(reduced), x, y), base, 'ordinary selection colors are unchanged');
        let flashFrames = 0;
        for (let frame = 0; frame < 40; frame++) {
          const confirm = frame < 5 ? 32 : 0;
          step(seat === 0 ? confirm : 0, seat === 1 ? confirm : 0);
          assert.equal(reduced._th03_classic_scene(), 3);
          assert.equal(Buffer.compare(commands(reduced), commands(full)), 0, 'original confirmation audio');
          const original = colorAt(pixels(full), x, y);
          if (original <= base) continue;
          assert.equal(colorAt(pixels(reduced), x, y), blend(base, original, flashTenths), '20% selection flash');
          flashFrames++;
        }
        assert.ok(flashFrames >= 5, `seat ${seat + 1} confirmation visibly flashes in the original`);
      }
      console.log('Versus selection: tested the 20% confirmation pulse on both seats');
    }
    for (let frame = 0; frame < 750 && !reduced._th03_classic_surrender_allowed(); frame++) {
      const confirm = frame % 60 < 5 ? 32 : 0;
      step(confirm, confirm);
    }
    assert.equal(reduced._th03_classic_scene(), 9);
    assert.ok(reduced._th03_classic_surrender_allowed());
    assert.equal(Buffer.compare(pixels(reduced), pixels(full)), 0, 'ordinary frames are unchanged');

    if (name === 'Reimu') {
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

    const base = [22, 342].map(left => dominant(pixels(reduced), left));
    let previous = [reduced, full].map(module => Buffer.from(pixels(module)));
    const largestJump = [0, 0];
    const signals = [[],[]];
    const openingEnd = slot === 1 ? 80 : slot === 8 ? 64 : 63;
    let soundCues = 0, audibleFrames = 0, openingDifferences = 0, lateDifferences = 0;
    let paletteSpan = 0, spanFrame, jumpFrame;
    for (let frame = -1; frame < 183; frame++) {
      if (frame === 55 && bombSeats === 1) {
        for (const module of [reduced, full]) {
          const state = module._th03_semantic_state_hash();
          assert.equal(module._th03_classic_capture(0), 1);
          assert.equal(module._th03_classic_restore(0), 1);
          assert.equal(module._th03_semantic_state_hash(), state);
        }
      }
      step(frame === -1 && (bombSeats & 1) ? 16 : 0, frame === -1 && (bombSeats & 2) ? 16 : 0);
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
      if (difference) frame < openingEnd ? openingDifferences++ : lateDifferences++;
      for (const [index, image] of [softened, authored].entries()) {
        const jump = Math.max(fieldJump(previous[index], image, 22), fieldJump(previous[index], image, 342));
        if (jump > largestJump[index]) {
          if (index === 0) jumpFrame = frame;
          largestJump[index] = jump;
        }
      }
      previous = [softened, authored].map(image => Buffer.from(image));
      // Sample both fields' dominant palette through the entire Bomb, not
      // just the bright-white frame or the opponent's stabilized late tone.
      for (const [index, left] of [22, 342].entries()) {
        const color = dominant(softened, left), delta = rgbDelta(color, base[index]);
        if (delta > paletteSpan) {
          paletteSpan = delta;
          spanFrame = [frame, reduced._th03_classic_scene(), index, color.toString(16), base[index].toString(16)];
        }
      }
      if(!stableTone) continue;
      for (const [index, game] of [reduced,full].entries()) {
        // The other seat isolates the full-screen tone from the caster's art.
        signals[index].push(dominant(pixels(game), 342));
      }
    }
    assert.ok(openingDifferences > 0, name + ' opening flashes are attenuated');
    assert.ok(soundCues > 0 && audibleFrames > 0, name + ' played original sound effects');
    assert.ok(lateDifferences > 0, name + ' late compositing is active');
    if (stableTone) {
      const neutral = base[1];
      const tonedPalette = [0, 8, 16].reduce((color, shift) => {
        const channel = ((neutral >>> shift) & 255) / 17;
        const toned = stableTone < 100 ? Math.floor(channel * stableTone / 100) :
          15 - Math.floor((15 - channel) * (200 - stableTone) / 100);
        return color + ((17 * toned) << shift);
      }, 0xff000000);
      const expected = blend(neutral, tonedPalette, flashTenths);
      assert.ok(new Set(signals[1].slice(start + 1, end + 1)).size > 1, name + ' originally flashes on the opposite seat');
      assert.deepEqual([...new Set(signals[0].slice(start + 1, end + 1))], [expected], name + ' retains the steady tone at 20%');
    }
    console.log(`${name} bomb: ${openingDifferences}/${lateDifferences} early/late frames reduced; field delta ${paletteSpan}/255; largest frame jump ${largestJump.map(n => (100*n).toFixed(1)).join('/')}% (reduced/original); unchanged audio (${soundCues} cues), state and replay`);
    assert.ok(paletteSpan <= maxFlashDelta, `${name} bomb changes the field background by at most 20%: ${paletteSpan}/255 at ${spanFrame}`);
    assert.ok(largestJump[0] < 0.1, `${name} bomb has no large-area brightness jump with reduced flash: frame ${jumpFrame}`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
