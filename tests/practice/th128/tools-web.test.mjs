import { mountThprac128ToolsPanel } from '../../../ports/th128/site/runtime/thprac128-imgui-panels.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameStepper } from '../../../ports/th128/site/runtime/timing.mjs';
import { StageMusic } from '../../../ports/th128/site/runtime/sound.mjs';
import { createThprac128Session } from '../../../ports/th128/site/runtime/thprac128.mjs';
import { bootPlay } from '../../runtime/th128/play.mjs';
import * as tools from '../../../ports/th128/site/runtime/thprac128-tools.mjs';
test('normal-speed practice uses the ordinary deadline while playback keeps its budget', () => {
  const Clock = tools.Thprac128LogicClock,
    clock = new Clock();
  clock.advance(0, true, 60);
  const frame = 1000 / 60;
  assert.deepEqual([100, 100, 100+frame, 100+frame, 200, 201].map(now => clock.advance(now, true, 60).steps),
    [1, 0, 1, 0, 1, 0]);
  clock.reset();
  clock.advance(0, true, 60, {playback: true});
  const stamps = [249, 266, 283, 300, 317, 334];
  const counts = stamps.map((now) => clock.advance(now, true, 60, {playback: true}).steps);
  assert.ok(
    counts.every((count) => count <= 4),
    JSON.stringify(counts),
  );
  assert.equal(
    counts.reduce((total, count) => total + count, 0),
    20,
  );
});
test('speed changes actual fixed60 step count without changing logic dt and clears paused debt', () => {
  const C = tools.Thprac128LogicClock,
    fixed = new FrameStepper(),
    clock = new C(fixed);
  assert.equal(clock.advance(0, true, 120).steps, 0);
  assert.equal(clock.advance(1000 / 60, true, 120).steps, 2);
  assert.equal(fixed.step, 1000 / 60);
  assert.equal(clock.advance(50, false, 120).steps, 0);
  assert.equal(clock.advance(100, true, 120).steps, 6);
  assert.equal(clock.advance(1000, true, 120).stalled, true);
  clock.reset();
  clock.advance(0, true, 6000);
  assert.equal(clock.advance(1000 / 60, true, 6000).steps, 100);
});
test('upstream speed domains and preset quantization are enforced at actual options boundary', () => {
  const check = tools.validateThprac128Speed;
  assert.deepEqual(check({ fps: 75, slow: 15, fast: 21, free: false }), {
    fps: 75,
    slow: 15,
    fast: 21,
    free: false,
  });
  for (const value of [
    { fps: 59 },
    { fps: 6001, free: true },
    { slow: 0 },
    { slow: 61 },
    { fast: 0 },
    { fast: 22 },
    { fps: 61, free: false },
    { fps: 60.5, free: true },
  ])
    assert.throws(() => check(value));
});
test('owned enable and locale survive new store instance and launcher override is scoped', () => {
  const C = tools.Thprac128Settings,
    data = new Map([['personal-save', 'protected']]),
    storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
    a = new C(storage);
  assert.deepEqual(a.read(), { enabled: true, locale: 'zh' });
  a.write({ enabled: false, locale: 'ja' });
  assert.deepEqual(new C(storage).read(), { enabled: false, locale: 'ja' });
  assert.deepEqual(a.launch({ options: { thpracEnabled: true } }), { enabled: true, locale: 'ja' });
  assert.equal(data.get('personal-save'), 'protected');
  assert.throws(() => a.write({ enabled: 1, locale: 'ja' }));
});
test('real StageMusic retains matching practice source, fades when disabled and disposes on exit', () => {
  const param = {
      value: 1,
      cancelScheduledValues() {},
      setValueAtTime(v) {
        this.value = v;
      },
      exponentialRampToValueAtTime(v) {
        this.value = v;
      },
    },
    audio = {
      currentTime: 0,
      createGain: () => ({ gain: { ...param }, connect() {}, disconnect() {} }),
      createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {} }),
    },
    music = new StageMusic(audio, { connect() {} });
  music.track = { name: 'th128_02.wav', loopStart: 0, loopEnd: 1 };
  music.buffer = { duration: 2 };
  music.start();
  assert.equal(typeof music.setPracticeOwner, 'function', 'actualStageMusic practice policy missing');
  const owner = {},
    next = {};
  music.setPracticeOwner(owner, { enabled: true, section: 5, replay: false });
  const source = music.source;
  assert.equal(music.retainPracticeOwner(owner, next, 'th128_02.wav'), true);
  assert.equal(music.source, source);
  music.setPracticeOwner(next, { enabled: false, section: 5, replay: false });
  music.fadeOutFrames(60);
  assert.equal(music.fade.source, source);
  music.dispose();
  assert.equal(music.source, null);
});
test('F1 toggles native tools but replay swallows live tool changes', async () => {
  const { state, key, input } = await bootPlay();
  const masks = [];
  state.thpracTools = { snapshot: () => ({ mask: 0 }), setMask: (n) => masks.push(n) };
  state.stageSelection = { thprac: createThprac128Session() };
  key('keydown', 'F1');
  key('keyup', 'F1');
  assert.deepEqual(masks, [1]);
  state.replayPlayback = {};
  key('keydown', 'F2');
  assert.deepEqual(masks, [1]);
  input.dispose();
});

test('tools panel close only releases capture once', () => {
  let closes = 0;
  const panel = mountThprac128ToolsPanel({
    getOwner: () => null,
    onOpen() {},
    onClose: () => closes++,
    onChange() {},
    refreshReplay: async () => {},
  });
  panel.close();
  assert.equal(closes, 0);
  panel.open(true);
  panel.close();
  panel.close();
  assert.equal(closes, 1);
});
test('external fixed-clock reset drops pending practice wall-clock debt', () => {
  const C = tools.Thprac128LogicClock,
    fixed = new FrameStepper(),
    clock = new C(fixed);
  clock.advance(0, true, 120);
  assert.equal(clock.advance(1000 / 60, true, 120).steps, 2);
  fixed.reset();
  assert.equal(clock.advance(100, true, 120).steps, 0);
});
test('a matching restart inherits tools, speed and music, a different section does not', async () => {
  const { state, inheritThpracTools } = await bootPlay({ expose: ['inheritThpracTools'] });
  const speed = { fps: 120, slow: 15, fast: 2, free: false };
  state.stageSelection = { thprac: createThprac128Session() };
  state.thpracTools = { snapshot: () => ({ mask: 65, frame: 2 }), speedFor: () => speed };
  const next = inheritThpracTools({ thprac: createThprac128Session() });
  assert.deepEqual(next.thpracRestartTools, { mask: 65, speed });
  assert.equal(next.thpracRetainFrom, state.stageSelection);
  const changed = inheritThpracTools({ thprac: createThprac128Session({ section: 5 }) });
  assert.equal(changed.thpracRestartTools, undefined);
  assert.equal(changed.thpracRetainFrom, undefined);
});
