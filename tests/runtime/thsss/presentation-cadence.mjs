import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Launch the actual browser loop with a controlled clock and a recording host.
// The generated NativeAOT factory is unused when a prepared runtime is supplied.
const main = new URL("../../../ports/thsss/THSSS.Browser/wwwroot/main.js", import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL === main.href && name === "./THSSS.Browser.js") {
      return { url: "data:text/javascript,export default null", shortCircuit: true };
    }
    return next(name, context);
  },
});
globalThis.document = { hidden: false, getElementById: () => null, querySelector: () => ({}) };
globalThis.window = globalThis;
globalThis.__thsssArchive = new Uint8Array([1]);
const { launchRuntime } = await import(main);
hooks.deregister();

async function start(unlocked, now = 0) {
  let nextFrame;
  const draws = [];
  let logic = 0;
  let requested;
  globalThis.performance = { now: () => now };
  globalThis.requestAnimationFrame = callback => {
    assert.equal(nextFrame, undefined);
    nextFrame = callback;
  };
  const loop = await launchRuntime({
    options: { limitPresentationTo60: !unlocked },
    module: { _thsss_start() {}, _thsss_ready: () => 1 },
    host: {
      SetFpsUnlocked(value) { requested = value; },
      Simulate() { logic++; },
      Draw(alpha) { draws.push(alpha); },
    },
  });
  assert.equal(requested, Number(unlocked));
  return {
    advance(ms, timestamp) {
      now += ms;
      const frame = nextFrame;
      nextFrame = undefined;
      frame(timestamp ?? now);
      assert.equal(globalThis.__thsssFrameError, undefined);
    },
    get logic() { return logic; },
    draws,
    stop: loop.stop,
  };
}

for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
  for (const unlocked of [false, true]) {
    const run = await start(unlocked);
    for (let frame = 0; frame < hz * 10; frame++) run.advance(1000 / hz);
    assert.equal(run.logic, 600, hz + " Hz maintains 60 game ticks per second");
    assert.equal(run.draws.length, unlocked ? hz * 10 : 600, hz + " Hz presents at the selected rate");
    if (unlocked) {
      assert.ok(run.draws.every(alpha => alpha >= 0 && alpha <= 1));
      if (hz === 120) assert.ok(Math.abs(run.draws[0] - 0.5) < 1e-6);
    } else {
      assert.ok(run.draws.every(alpha => alpha === 1));
    }
    run.stop();
  }
}

// Round the timestamp, not the period. For instance, at 60 Hz a 33.3 ms
// timestamp is followed by 50.0 ms, crossing two strict deadlines at once.
for (const unlocked of [false, true]) {
  for (const hz of [60, 120, 144]) for (const units of [1, 10]) {
    const run = await start(unlocked);
    let last = 0;
    for (let i = 1; i <= hz * 10; i++) {
      const now = Math.round(i * 1000 * units / hz) / units;
      const before = run.logic;
      run.advance(now - last);
      last = now;
      assert.ok(run.logic - before <= 1);
    }
    assert.equal(run.logic, 600, hz + " Hz with rounded timestamps");
    assert.equal(run.draws.length, unlocked ? hz * 10 : 600);
    assert.ok(run.draws.every(alpha => alpha >= 0 && alpha <= 1));
    run.stop();
  }
  // The refresh can begin before launchRuntime samples performance.now().
  // Charge the first 14 ms once, even when the first display time was 97.
  const startup = await start(unlocked, 100);
  startup.advance(1, 97);
  startup.advance(13);
  assert.equal(startup.logic, 0);
  assert.equal(startup.draws.length, unlocked ? 2 : 0);
  startup.advance(2);
  assert.equal(startup.logic, 1);
  startup.stop();

  const early = await start(unlocked);
  for (const [delta, count] of [[16, 1], [0, 1], [16, 1], [1, 2]]) {
    early.advance(delta);
    assert.equal(early.logic, count);
  }
  assert.ok(early.draws.every(alpha => alpha >= 0 && alpha <= 1));
  early.stop();
}

// A slow refresh still produces one presentation. No leftover debt may run
// when the next callback arrives at exactly the same time.
for (const unlocked of [false, true]) {
  const slow = await start(unlocked);
  for (const delta of [1000 / 30, 100, 1000]) {
    const before = slow.logic;
    const previous = slow.draws.length;
    slow.advance(delta);
    assert.equal(slow.draws.length, previous + 1);
    assert.equal(slow.logic, before + 1);
    slow.advance(0);
    assert.equal(slow.logic, before + 1);
    assert.equal(slow.draws.length, previous + 1 + Number(unlocked));
    slow.advance(1000 / 60);
    assert.equal(slow.logic, before + 2);
  }
  slow.stop();
}

const run = await start(true);
run.advance(4);
for (let i = 0; i < 30; i++) run.advance(0);
assert.equal(run.logic, 0);
assert.equal(run.draws.length, 31);
assert.ok(run.draws.every(alpha => Math.abs(alpha - 0.24) < 1e-6));

document.hidden = true;
run.advance(1000);
assert.equal(run.logic, 0);
assert.equal(run.draws.length, 31);
document.hidden = false;
run.advance(14);
assert.equal(run.logic, 0);
run.advance(3);
assert.equal(run.logic, 1);
assert.equal(run.draws.length, 33);
run.stop();
run.advance(20);
assert.equal(run.logic, 1);
assert.equal(run.draws.length, 33);
