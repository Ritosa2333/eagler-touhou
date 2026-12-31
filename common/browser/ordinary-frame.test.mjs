import assert from 'node:assert/strict';
import test from 'node:test';
import {ordinaryFrame} from './ordinary-frame.mjs';

function schedule(interval) {
  let previous = 0, remainder = 0;
  return now => {
    const frame = ordinaryFrame(remainder + now - previous, interval);
    previous = now;
    remainder = frame.remainder;
    assert.ok(remainder >= 0 && remainder < interval);
    return frame.steps;
  };
}

test('late callbacks skip whole deadlines without advancing twice or repaying the gap later', () => {
  for (const interval of [1000 / 60, 1000 / 56, 17.5]) {
    const wake = schedule(interval);
    assert.deepEqual([100, 100, 100 + interval].map(wake), [1, 0, 1]);
    const next = (Math.floor(100 / interval) + 2) * interval;
    assert.deepEqual([next - 0.01, next, next, next + interval].map(wake), [0, 1, 0, 1]);
  }
});

test('extra display callbacks leave both the deadline and the game rate intact', () => {
  for (const hz of [60, 120, 144]) {
    for (const rate of [56, 60]) {
      const wake = schedule(1000 / rate);
      let count = 0;
      for (let frame = 0; frame <= hz * 10; ++frame) {
        const now = frame * 1000 / hz;
        count += wake(now);
        assert.equal(count, Math.floor(frame * rate / hz));
        assert.equal(wake(now), 0);
      }
    }
  }
});

test('borrowing for a slightly early callback does not shorten the following period', () => {
  const interval = 1000 / 56;
  const early = ordinaryFrame(interval - 1, interval, 1);
  assert.deepEqual(early, {steps: 1, remainder: -1});
  const idle = ordinaryFrame(early.remainder + interval - 1, interval, 1);
  assert.equal(idle.steps, 0);
  assert.equal(ordinaryFrame(idle.remainder + 1, interval, 1).steps, 1);
  assert.equal(ordinaryFrame(interval - 1, interval).steps, 0);
});
