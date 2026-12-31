import assert from 'node:assert/strict';
import test from 'node:test';
import {ordinaryFrame} from '../../common/browser/ordinary-frame.mjs';
import {createPracticeClock} from '../../ports/th04/web/practice-config.js';
import {createExternalReplayHost} from '../../ports/th04/web/replay/external-host.js';

const period = 1000 * 9328 / 526315;

// Call the real imported sleep handler from JS, with a timer we can wake
// early, late or twice at the same instant. No time passes on a microtask.
function worker(t) {
  let now = 0, player = 1, timer, delay;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    delay = ms;
    timer = fn;
    return fn;
  });
  t.mock.method(globalThis, 'clearTimeout', id => {
    if (timer === id) timer = null;
  });
  const original = WebAssembly.Suspending;
  WebAssembly.Suspending = function (fn) { return fn; };
  t.after(() => {
    if (original) WebAssembly.Suspending = original;
    else delete WebAssembly.Suspending;
  });

  const clock = createPracticeClock();
  const input = [];
  const host = createExternalReplayHost({
    mode: 'record', clock, playerFrame: () => player,
    applyInput: command => input.push(command), onError: error => { throw error; }
  });
  const env = {initTimeoutSyncSleep: true, __asyncjs__syncSleep: true};
  host.attach({}, {env});
  assert.equal(env.initTimeoutSyncSleep(), 1);
  let pending;
  function sleep() { pending = env.__asyncjs__syncSleep(1, true); }
  sleep();
  return {
    host, input, clock, sleep,
    setFrame(value) { player = value; },
    elapse(ms) { now += ms; },
    get delay() { return delay; },
    get timer() { return timer; },
    async wake(dt) {
      now += dt;
      timer();
      if (timer) return false;
      await pending;
      return true;
    },
    async tick() {
      sleep();
      assert.ok(!timer);
      await pending;
    }
  };
}

test('TH04 player updates follow the ordinary clock across late, short and repeated worker wakes', async t => {
  const w = worker(t);
  let player = 1, phase = 0, elapsed = 0;
  const date = w.host.Date.now();
  for (const dt of [period, 3, 100, 0, period, 680, 0, period,
    ...[60, 120, 144].flatMap(hz => Array(5 * hz).fill(1000 / hz))]) {
    const due = ordinaryFrame(phase + dt, period);
    phase = due.remainder;
    assert.equal(await w.wake(dt), !!due.steps);
    if (!due.steps) continue;
    // The guest requests integer-millisecond sleeps. Finish this update
    // after the next 17 or 18 sleeps and publish the next player signal.
    const next = Math.ceil(player * period);
    for (++elapsed; elapsed < next; ++elapsed) await w.tick();
    assert.equal(w.host.performance.now(), elapsed);
    assert.equal(w.host.Date.now() - date, elapsed);
    w.setFrame(++player);
    w.sleep();
    assert.equal(await w.wake(0), false);
  }
});

test('TH04 worker pause retains queued input and a missing player signal returns to normal sleep', async t => {
  const w = worker(t);
  w.host.queue({type: 'key', code: 'KeyZ', down: true});
  w.host.pause(true);
  w.timer();
  assert.deepEqual(w.input, []);
  w.elapse(500);
  w.host.pause(false);
  assert.equal(await w.wake(0), true);
  assert.equal(w.host.performance.now(), 1);
  w.setFrame(2);
  w.sleep();
  assert.equal(await w.wake(0), false);
  assert.equal(await w.wake(period), true);
  assert.equal(w.input.length, 1);
  for (let i = 1; i < Math.ceil(period); ++i) await w.tick();
  w.sleep();
  assert.equal(w.delay, 1);
  assert.equal(await w.wake(1), true);
  w.setFrame(null);
  w.sleep();
  assert.equal(w.delay, 1);
  assert.equal(await w.wake(1), true);
  w.setFrame(3);
  w.clock.setSpeed(2);
  w.sleep();
  assert.equal(w.delay, .5);
  assert.equal(await w.wake(.5), true);
  w.setFrame(4);
  w.clock.setSpeed(.5);
  w.sleep();
  assert.equal(w.delay, 2);
  assert.equal(await w.wake(2), true);
  w.setFrame(5);
  w.clock.setSpeed(1);
  w.sleep();
  assert.equal(await w.wake(0), false);
  assert.equal(await w.wake(period), true);
});

test('pausing and resuming before a player deadline does not bring that update forward', async t => {
  const w = worker(t);
  w.host.pause(true);
  w.timer();
  w.host.pause(false);
  assert.equal(await w.wake(0), false);
  assert.equal(await w.wake(period / 2), false);
  assert.equal(await w.wake(period / 2), true);
});
