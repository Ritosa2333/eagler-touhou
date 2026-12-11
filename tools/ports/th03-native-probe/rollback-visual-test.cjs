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
  predicted._th03_classic_surrender(1, 1);
  let surrenderCorrections = 0;
  for (let frame = 0; frame < 900 && predicted._th03_classic_scene() === 9; frame++) {
    const captured = predicted._th03_classic_capture(0);
    const state = predicted._th03_semantic_state_hash();
    step(predicted, 0, 0);
    if (captured) {
      if (predicted._th03_classic_scene() === 9) {
        assert.equal(predicted._th03_classic_restore(0), 1, `recover surrender transition at ${frame}`);
        assert.equal(predicted._th03_semantic_state_hash(), state);
        step(predicted, 0, 0);
        surrenderCorrections++;
      }
      predicted._th03_classic_release_visual(0);
    }
  }
  assert.ok(surrenderCorrections >= 2, 'covered recovery before and across the surrender presenter boundary');
  confirmed._th03_classic_destroy(); predicted._th03_classic_destroy();
  console.log(`TH03 speculative gameplay: ${speculativeCorrections} matching recoveries | surrender boundaries: ${surrenderCorrections}`);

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
  console.log(`TH03 opponent presentation: verified ${changed} changed native images with byte-identical local playfield, state and replay`);
})().catch(error => { console.error(error); process.exitCode = 1; });
