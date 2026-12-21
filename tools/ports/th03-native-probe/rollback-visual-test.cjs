const assert = require('node:assert/strict');
const { readdir, readFile } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const create = require(resolve(process.argv[2]));
const [content, ui] = process.argv.slice(3, 5);
const referencePath = process.argv[5];
const tickMs = 1000 * 9328 / 526315;
let clock = 0;
Object.defineProperty(performance, 'now', { value: () => clock });

async function files(dir, prefix = '') {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const source = join(dir, entry.name), path = prefix + '/' + entry.name;
    if (entry.isDirectory()) result.push([path], ...await files(source, path));
    else if (entry.isFile()) result.push([path, await readFile(source)]);
  }
  return result;
}

function step(engine, left, right) {
  assert.equal(engine._th03_classic_step_pair(left, right, left | right, 0), 0);
}

function pixels(engine, phase) {
  const ptr = engine._th03_classic_present(phase);
  assert.ok(ptr);
  return Buffer.from(engine.HEAPU8.slice(ptr, ptr + 640 * 400 * 4));
}

const samePixels = (a, b, message) => assert.equal(Buffer.compare(a, b), 0, message);

(async () => {
  const [straight, corrected] = await Promise.all([create(), create()]);
  const reference = referencePath ? await require(resolve(referencePath))() : null;
  const assets = [...await files(content), ['/PODDUI'], ...await files(ui, '/PODDUI')];
  function initialize(engine, seed = 42) {
    for (const dir of ['/content', '/user', '/user/REPLAY']) engine.FS.mkdir(dir);
    for (const [path, bytes] of assets) {
      if (bytes) engine.FS.writeFile('/content' + path, bytes);
      else engine.FS.mkdir('/content' + path);
    }
    engine._th03_classic_external_music(1);
    engine._th03_classic_room_seed(seed);
    assert.equal(engine._th03_classic_create_versus(), 1);
    engine._th03_classic_defer_audio();
  }
  function start(left, right, baseline, seed = 42) {
    initialize(left, seed); initialize(right, seed);
    if (baseline) initialize(baseline, seed);
    for (let i = 0; i < 750 && !left._th03_classic_surrender_allowed(); i++) {
      const confirm = i % 60 < 5 ? 32 : 0;
      clock += tickMs;
      step(left, confirm, confirm); step(right, confirm, confirm);
      if (baseline) {
        step(baseline, confirm, confirm);
        if (i % 8 === 0)
          samePixels(pixels(left, 256), pixels(baseline, 256), `selection and entry reference frame ${i}`);
      }
    }
    assert.ok(left._th03_classic_surrender_allowed() && right._th03_classic_surrender_allowed());
  }
  start(straight, corrected, reference);
  // DD5C/DD7B: Shift is a held shot, including the three released ticks
  // needed before another volley. Old recordings bypassed the opener.
  for (const m of [straight, corrected]) {
    assert.equal(m._th03_classic_capture(0), 1);
    m._th03_classic_charge_enable(1);
  }
  for (const seat of [0, 1]) {
    const shots = [];
    for (let i = 0; i < 32; ++i) {
      const held = i === 8 || i === 11 || i >= 15;
      const lanes = [0, 0];
      if (held) lanes[seat] = 32;
      step(straight, ...lanes);
      assert.equal(corrected._th03_classic_step_pair(...lanes, lanes[seat], held ? 1 << seat : 0), 0);
      assert.equal(corrected._th03_semantic_state_hash(), straight._th03_semantic_state_hash());
      const ptr = corrected._th03_classic_audio_commands();
      for (let j = 0; j < corrected._th03_classic_audio_command_count(); ++j) {
        const at = ptr + 4 * j;
        if (corrected.HEAPU8[at] === 8 && corrected.HEAPU8[at + 2] === 1) shots.push(i);
      }
      if (i === 15) assert.equal(corrected._th03_classic_charge_get(seat, 0), 0);
      if (i === 16) assert.ok(corrected._th03_classic_charge_get(seat, 0) > 0);
    }
    assert.deepEqual(shots, [8, 15]);
    for (const m of [straight, corrected]) assert.equal(m._th03_classic_restore(0), 1);
  }
  for (const m of [straight, corrected]) {
    m._th03_classic_release_visual(0);
    m._th03_classic_charge_enable(0);
  }
  console.log('TH03 Shift: both seats match held Z, including opener and release spacing');
  // Seed 42: stationary rapid fire triggers a point-based boss declaration.
  // Compare the held image to a fresh composition after a rewind, then
  // verify the original palette alternation with reduced flash disabled.
  for (const m of [straight, corrected]) assert.equal(m._th03_classic_capture(0), 1);
  for (let i = 0; i <= 1020; ++i) {
    const fire = i % 4 === 0 ? 32 : 0;
    step(straight, fire, fire);
    step(corrected, fire, fire);
  }
  const heldFrame = straight._th03_classic_logic_frame();
  const still = pixels(straight, 256);
  corrected._th03_classic_reduced_flash(0);
  let previous;
  for (let i = 0; i < 27; ++i) {
    assert.equal(straight._th03_semantic_interstitial(), 1);
    assert.equal(straight._th03_classic_logic_frame(), heldFrame);
    samePixels(pixels(straight, 256), still, 'static Warning with reduced flash');
    if (i === 13) {
      assert.equal(straight._th03_classic_capture(1), 1);
      step(straight, 4, 8);
      pixels(straight, 128);
      assert.equal(straight._th03_classic_restore(1), 1);
      straight._th03_classic_release_visual(1);
      samePixels(pixels(straight, 256), still, 'Warning rebuilt after rewind');
    }
    const flashing = pixels(corrected, 256);
    if (i > 1) assert.ok(!previous.equals(flashing), 'stock Warning alternates tones');
    previous = flashing;
    step(straight, 0, 0);
    step(corrected, 0, 0);
    assert.equal(straight._th03_semantic_state_hash(), corrected._th03_semantic_state_hash());
  }
  assert.equal(straight._th03_semantic_interstitial(), 0);
  assert.equal(straight._th03_classic_logic_frame(), heldFrame + 1);
  assert.ok(!pixels(straight, 256).equals(still));
  corrected._th03_classic_reduced_flash(1);
  for (const m of [straight, corrected]) {
    assert.equal(m._th03_classic_restore(0), 1);
    m._th03_classic_release_visual(0);
  }
  console.log('TH03 chain Warning: 27 held samples, stock tones, rollback and first live frame');
  assert.ok(straight._th03_classic_surrender_allowed() && corrected._th03_classic_surrender_allowed());
  const controls = frame => [
    (frame % 60 < 30 ? 36 : 40) | (frame === 160 ? 16 : 0),
    (frame % 60 < 30 ? 40 : 36) | (frame === 161 ? 16 : 0),
  ];
  let probes = 0, visiblyInterpolated = 0;
  for (let i = 0; i < 310;) {
    const length = i % 10 === 5 ? 2 : 1;
    if (i % 5 !== 0) {
      clock += tickMs;
      for (const engine of [straight, corrected]) step(engine, ...controls(i));
      if (reference) step(reference, ...controls(i));
      i++;
      continue;
    }
    const mid = pixels(corrected, 128), full = pixels(corrected, 256);
    if (!mid.equals(full)) visiblyInterpolated++;
    const shownFrame = corrected._th03_classic_logic_frame();
    assert.equal(corrected._th03_classic_capture(0), 1);
    const priorHash = corrected._th03_semantic_state_hash();
    for (let j = 0; j < length; j++) {
      clock += tickMs;
      const [left, right] = controls(i + j);
      step(straight, left, right);
      if (reference) step(reference, left, right);
      step(corrected, left, i % 20 === 10 ? (right ^ 12) : right);
    }
    clock += tickMs / 2;
    const phase = corrected._th03_classic_present_phase();
    assert.ok(phase >= 127 && phase <= 128, 'the live tick starts the interpolation clock');
    assert.equal(corrected._th03_classic_restore(0), 1);
    assert.equal(corrected._th03_classic_logic_frame(), shownFrame, 'rollback restores the fireball frame');
    assert.equal(corrected._th03_semantic_state_hash(), priorHash);
    samePixels(pixels(corrected, 128), mid, 'the restored frame keeps its motion layer');
    samePixels(pixels(corrected, 256), full, 'the restored frame keeps its reduced-flash layer');
    corrected._th03_classic_release_visual(0);
    corrected._th03_classic_speculative(0, 1);
    for (let j = 0; j < length; j++) step(corrected, ...controls(i + j));
    corrected._th03_classic_speculative(0, 0);
    assert.equal(corrected._th03_classic_present_phase(), phase, 'historical ticks do not reset presentation time');
    assert.equal(corrected._th03_semantic_state_hash(), straight._th03_semantic_state_hash());
    assert.equal(corrected._th03_semantic_replay_samples(), straight._th03_semantic_replay_samples());
    for (const part of [0, 128, 256]) {
      const expected = pixels(straight, part);
      samePixels(pixels(corrected, part), expected, `matching replay pixels at frame ${i}, phase ${part}`);
      if (reference) samePixels(expected, pixels(reference, part), `battle reference frame ${i}, phase ${part}`);
    }
    probes++;
    i += length;
  }
  assert.equal(probes, 62);
  assert.ok(visiblyInterpolated > 0, 'tested snapshots with visibly interpolated movement');
  console.log(`TH03 rollback visuals: ${probes} odd/even corrections, including Bomb; pixels, display clock, state and replay agree`);
  if (reference) {
    reference._th03_classic_destroy();
    console.log('TH03 reference framebuffer is byte-identical in selection, entry, motion and Bomb');
  }

  // Seed 42, tick 770: an isolated white pellet moves straight down over
  // a dark blue patch. Green is zero in the background and 238 in the mask.
  for (let i = 310; i <= 770; ++i) step(straight, ...controls(i));
  const pelletState = straight._th03_semantic_state_hash();
  let previousY = -1;
  for (const phase of [0, 32, 64, 96, 128, 160, 192, 224, 255, 256]) {
    const rgba = pixels(straight, phase);
    let mass = 0, sx = 0, sy = 0, xx = 0, yy = 0;
    for (let y = 64; y < 78; ++y) for (let x = 213; x < 226; ++x) {
      const weight = rgba[(640 * y + x) * 4 + 1] / 238;
      mass += weight;
      sx += x * weight; sy += y * weight;
      xx += x * x * weight; yy += y * y * weight;
    }
    const spreadX = Math.sqrt(xx / mass - (sx / mass) ** 2);
    const spreadY = Math.sqrt(yy / mass - (sy / mass) ** 2);
    assert.ok(Math.abs(mass - 48) < 0.5, 'preserve native pellet area');
    assert.ok(Math.abs(spreadY / spreadX - 1) < 0.01, 'round pellet at phase ' + phase);
    assert.ok(sy / mass > previousY, 'the pellet advances between native scanlines');
    previousY = sy / mass;
  }
  assert.equal(straight._th03_semantic_state_hash(), pelletState);
  console.log('TH03 pellet: round, constant area and continuous motion across ten phases');

  const [confirmed, predicted] = await Promise.all([create(), create()]);
  start(confirmed, predicted, null, 1947);
  let speculativeCorrections = 0;
  for (let frame = 0; frame < 480; frame++) {
    const inputs = controls(frame);
    if (predicted._th03_classic_capture(0)) {
      const state = predicted._th03_semantic_state_hash();
      predicted._th03_classic_speculative(1, 0);
      step(predicted, ...inputs);
      predicted._th03_classic_speculative(0, 0);
      speculativeCorrections++;
      assert.equal(predicted._th03_classic_restore(0), 1, `recover speculative presenter boundary at ${frame}`);
      assert.equal(predicted._th03_semantic_state_hash(), state);
      predicted._th03_classic_release_visual(0);
    }
    step(confirmed, ...inputs); step(predicted, ...inputs);
    assert.equal(predicted._th03_semantic_state_hash(), confirmed._th03_semantic_state_hash());
    assert.equal(predicted._th03_semantic_replay_samples(), confirmed._th03_semantic_replay_samples());
    if (frame % 60 === 0)
      samePixels(pixels(predicted, 256), pixels(confirmed, 256), `confirmed presenter recovery at ${frame}`);
  }
  assert.ok(speculativeCorrections > 300, 'covered continuous speculative gameplay and Bomb recovery');
  assert.equal(predicted._th03_classic_capture(0), 1);
  const beforeSurrender = predicted._th03_semantic_state_hash();
  const beforeSamples = predicted._th03_semantic_replay_samples();
  predicted._th03_classic_surrender(1, 1);
  step(predicted, 0, 0);
  assert.equal(predicted._th03_classic_restore(0), 1, 'recover from the unfinished surrender presenter');
  assert.equal(predicted._th03_semantic_state_hash(), beforeSurrender);
  assert.equal(predicted._th03_semantic_replay_samples(), beforeSamples);
  samePixels(pixels(predicted, 256), pixels(confirmed, 256), 'surrender recovery restores the complete image');
  predicted._th03_classic_release_visual(0);
  confirmed._th03_classic_surrender(1, 1);
  predicted._th03_classic_surrender(1, 1);
  let surrenderCorrections = 0;
  let terminalGuards = 0;
  for (let frame = 0; frame < 900 && predicted._th03_classic_scene() === 9; frame++) {
    const captured = predicted._th03_classic_capture(0);
    const state = predicted._th03_semantic_state_hash();
    if (captured) {
      const serial = predicted._th03_classic_match_serial();
      predicted._th03_classic_speculative(1, 0);
      step(predicted, 1, 2);
      predicted._th03_classic_speculative(0, 0);
      terminalGuards += predicted._th03_classic_boundary();
      assert.equal(predicted._th03_classic_scene(), 9);
      assert.equal(predicted._th03_classic_match_serial(), serial, 'prediction cannot commit the result');
      assert.equal(predicted._th03_classic_restore(0), 1, `recover surrender transition at ${frame}`);
      assert.equal(predicted._th03_semantic_state_hash(), state);
      predicted._th03_classic_release_visual(0);
      surrenderCorrections++;
    }
    step(confirmed, 0, 0); step(predicted, 0, 0);
    assert.equal(predicted._th03_semantic_state_hash(), confirmed._th03_semantic_state_hash());
    assert.equal(predicted._th03_semantic_replay_samples(), confirmed._th03_semantic_replay_samples());
    if (frame % 30 === 0)
      samePixels(pixels(predicted, 256), pixels(confirmed, 256), `confirmed result image at ${frame}`);
  }
  assert.ok(surrenderCorrections >= 300, 'covered recoveries throughout the result summary');
  assert.ok(terminalGuards >= 1, 'the terminal transition was attempted but not committed speculatively');
  assert.equal(predicted._th03_classic_match_serial(), 1);
  assert.equal(predicted._th03_classic_match_winner(), confirmed._th03_classic_match_winner());
  confirmed._th03_classic_destroy(); predicted._th03_classic_destroy();
  console.log(`TH03 speculative gameplay: ${speculativeCorrections} matching recoveries | surrender boundaries: ${surrenderCorrections}`);

  const [normalRound, rollbackRound] = await Promise.all([create(), create()]);
  start(normalRound, rollbackRound, null, 1947);
  for (const engine of [normalRound, rollbackRound]) {
    engine._th03_classic_surrender(1, 0);
    step(engine, 0, 0);
  }
  const firstRound = normalRound._th03_semantic_round();
  for (let frame = 0; normalRound._th03_semantic_round() === firstRound && frame < 900; frame++) {
    const sampled = rollbackRound._th03_classic_capture(0);
    const before = rollbackRound._th03_semantic_state_hash();
    const count = rollbackRound._th03_semantic_replay_samples();
    step(normalRound, 0, 0);
    if (normalRound._th03_semantic_round() !== firstRound) {
      assert.equal(sampled, 1, 'the repeat-round boundary has a rollback image');
      rollbackRound._th03_classic_speculative(1, 0);
      step(rollbackRound, 0, 0);
      rollbackRound._th03_classic_speculative(0, 0);
      assert.equal(rollbackRound._th03_classic_boundary(), 0);
      assert.equal(rollbackRound._th03_semantic_round(), normalRound._th03_semantic_round());
      samePixels(pixels(rollbackRound, 256), pixels(normalRound, 256), 'predicted repeat-round image');
      assert.equal(rollbackRound._th03_classic_restore(0), 1);
      assert.equal(rollbackRound._th03_semantic_state_hash(), before);
      assert.equal(rollbackRound._th03_semantic_replay_samples(), count);
      assert.equal(rollbackRound._th03_semantic_round(), firstRound);
    }
    if (sampled) rollbackRound._th03_classic_release_visual(0);
    step(rollbackRound, 0, 0);
    assert.equal(rollbackRound._th03_semantic_state_hash(), normalRound._th03_semantic_state_hash());
    assert.equal(rollbackRound._th03_semantic_replay_samples(), normalRound._th03_semantic_replay_samples());
  }
  assert.equal(normalRound._th03_semantic_round(), firstRound + 1, 'covered a real repeat round');
  samePixels(pixels(rollbackRound, 256), pixels(normalRound, 256), 'confirmed repeat-round image');
  normalRound._th03_classic_destroy(); rollbackRound._th03_classic_destroy();
  console.log('TH03 repeat round: predicted frame, rollback image, replay samples and confirmed frame agree');

  const [direct, buffered] = await Promise.all([create(), create()]);
  start(direct, buffered);
  for(const engine of [direct, buffered]) engine._th03_classic_peer_seat(1);
  const anchors=[];
  let changed=0;
  for(let frame=0;frame<36;frame++){
    const diagonal=[5,9,10,6][Math.floor(frame/9)];
    direct._th03_classic_peer_frame(frame,-1);
    buffered._th03_classic_peer_frame(frame,(frame-4)*8);
    clock+=tickMs;
    step(direct,0,diagonal);step(buffered,0,diagonal);
    assert.equal(direct._th03_semantic_state_hash(),buffered._th03_semantic_state_hash());
    assert.equal(direct._th03_semantic_replay_samples(),buffered._th03_semantic_replay_samples());
    anchors.push(direct._th03_classic_peer_shown());
    const painted=buffered._th03_classic_peer_shown();
    assert.ok(painted>=0);
    assert.equal(painted,anchors[Math.max(0,frame<4?frame:frame-4)],'the rendered destination is the ordered pose');
    if(frame>=4&&painted!==anchors[frame]){
      const a=pixels(direct,256),b=pixels(buffered,256);
      assert.notEqual(Buffer.compare(a,b),0,'the destination changes actual canvas pixels');
      for(let row=0;row<400;row++){
        const start=row*640*4,end=start+320*4;
        samePixels(a.subarray(start,end),b.subarray(start,end),'the local playfield is byte-identical');
      }
      changed++;
    }
  }
  assert.ok(changed>=20);
  for (let frame = 36; frame < 54; frame++) {
    // The native driver can consume a vblank without publishing a new pose.
    // In the second hole a discarded prediction previously painted that tick.
    if (frame === 45) {
      assert.equal(buffered._th03_classic_capture(0), 1);
      buffered._th03_classic_peer_frame(frame, -1);
      step(buffered, 0, 8);
      assert.equal(buffered._th03_classic_restore(0), 1);
      buffered._th03_classic_release_visual(0);
      buffered._th03_classic_peer_frame(frame, (frame - 4) * 8);
    }
    if (frame === 36 || frame === 45) continue;
    direct._th03_classic_peer_frame(frame, -1);
    buffered._th03_classic_peer_frame(frame, (frame - 4) * 8);
    clock += tickMs;
    step(direct, 0, 2); step(buffered, 0, 2);
    anchors[frame] = direct._th03_classic_peer_shown();
    const cursor = frame - 4;
    assert.equal(buffered._th03_classic_peer_shown(), anchors[cursor === 36 || cursor === 45 ? cursor - 1 : cursor],
      'a held vblank must not present an unconfirmed position');
    assert.equal(direct._th03_semantic_state_hash(), buffered._th03_semantic_state_hash());
  }
  console.log(`TH03 opponent presentation: verified ${changed} changed native images with byte-identical local playfield, state and replay`);
  // Seed 42: standing still is lethal at tick 3705. Moving right seven
  // ticks earlier dodges it, but the remote input is late.
  const [live, exact] = await Promise.all([create(), create()]);
  start(live, exact, null, 42);
  for (let i = 0; i < 3698; ++i) {
    clock += tickMs;
    step(live, 0, 0); step(exact, 0, 0);
  }
  for (const engine of [live, exact]) assert.equal(engine._th03_classic_capture(15), 1);
  for (let i = 0; i < 8; ++i) {
    assert.equal(live._th03_classic_capture(0), 1);
    const before = i === 7 && pixels(live, 256);
    live._th03_classic_speculative(1, 0);
    step(live, 0, 0);
    live._th03_classic_speculative(0, 0);
    assert.equal(live._th03_classic_boundary(), +(i === 7), 'reject only the lethal tick');
    if (i === 7) {
      assert.equal(live._th03_classic_restore(0), 1);
      samePixels(pixels(live, 256), before, 'rejecting a fatal hit preserves the last live image');
    }
    live._th03_classic_release_visual(0);
  }
  for (const direction of [8, 0]) {
    for (const engine of [live, exact]) assert.equal(engine._th03_classic_restore(15), 1);
    for (let i = 0; i < 12; ++i) {
      clock += tickMs;
      live._th03_classic_speculative(0, +(i < 7));
      step(live, direction, direction);
      step(exact, direction, direction);
      assert.equal(live._th03_classic_boundary(), 0);
    }
    assert.equal(live._th03_classic_surrender_allowed(), direction ? 1 : 0);
    assert.equal(live._th03_semantic_state_hash(), exact._th03_semantic_state_hash());
    assert.equal(live._th03_semantic_replay_samples(), exact._th03_semantic_replay_samples());
    samePixels(pixels(live, 256), pixels(exact, 256), 'late dodge and confirmed death match direct play');
  }
  console.log('TH03 lethal prediction: preserved pre-hit pixels; late dodge and real death match direct play');

  // Seed 512, Lunatic: same P1 bullet Warning with 2 vs 27 active
  // enemy/fireball explosions. Both routes use only normal player inputs.
  const battle = await create();
  assert.equal(battle._th03_classic_room_rank(3), 1);
  initialize(battle, 512);
  for (let i = 0; i < 750 && !battle._th03_classic_surrender_allowed(); ++i) {
    const confirm = i % 60 < 5 ? 32 : 0;
    step(battle, confirm, confirm);
  }
  assert.equal(battle._th03_classic_capture(15), 1);
  for (const [period, cut] of [[96, 2189], [24, 2133]]) {
    assert.equal(battle._th03_classic_restore(15), 1);
    function advance(f) {
      const rapid = f % 4 === 0;
      const left = f % period < period / 2 ? 4 : 8;
      const right = (f + (period === 96 ? 31 : 0)) % period < period / 2 ? 8 : 4;
      const hold = period === 24 && f % 360 < 125;
      const holdP2 = period === 96 && f % 290 < 165;
      step(battle, left | (rapid || hold ? 32 : 0), right | (rapid || hold || holdP2 ? 32 : 0));
    }
    for (let f = 0; f <= cut + 27; ++f) {
      // The earlier P2 Warning interrupts a pending palette write. A failed
      // capture here forces both peers to wait for input on every held tick.
      const offset = f - (period === 24 && f <= 2078 + 27 ? 2078 : cut);
      if (offset === -6 || (offset >= 1 && offset <= 27)) {
        const slot = offset === -6 || offset === 22 ? 0 : 1;
        assert.equal(battle._th03_classic_capture(slot), 1, 'Warning snapshot before tick ' + f);
        if (slot === 1) battle._th03_classic_release_visual(slot);
      }
      advance(f);
      if (offset < -6) continue;
      assert.equal(battle._th03_semantic_interstitial(), +(offset >= 0 && offset < 27));
      if (offset !== -1 && offset !== 27) continue;
      const state = battle._th03_semantic_state_hash(), samples = battle._th03_semantic_replay_samples();
      const image = pixels(battle, 128);
      assert.equal(battle._th03_classic_restore(0), 1);
      battle._th03_classic_speculative(1, 1);
      for (let tick = f - 5; tick <= f; ++tick) advance(tick);
      battle._th03_classic_speculative(0, 0);
      assert.equal(battle._th03_semantic_state_hash(), state);
      assert.equal(battle._th03_semantic_replay_samples(), samples);
      samePixels(pixels(battle, 128), image, 'six-tick Warning correction at ' + f);
      battle._th03_classic_release_visual(0);
    }
  }
  console.log('TH03 light and dense chains: Warning entry and exit survive six-tick rewinds');
})().catch(error => { console.error(error); process.exitCode = 1; });
