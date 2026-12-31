import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Pc98RollbackCore} from './rollback-client.mjs';

const module = await WebAssembly.compile(await readFile(new URL('./rollback-core.wasm', import.meta.url)));
const input = (buttons = 0) => ({buttons, mode: 0, x: 0, y: 0, flags: 0});
function start(t, players) {
  const core = new Pc98RollbackCore(module, {players, slot: 0, limit: 12, held: 0x6f, directions: 15, directionFrames: 2});
  t.after(() => core.close());
  return core;
}

test('th04 applies local input immediately and corrects late remote input before departure', t => {
  const core = start(t, 3);
  core.submit(0, 0, input(8));
  assert.deepEqual(core.prepare(0).map(v => v.buttons), [8, 0, 0]);
  core.commit(0);
  core.submit(1, 0, input(4));
  core.submit(2, 0, input(8));
  assert.equal(core.dirty, 0);
  core.rewind(0);
  assert.deepEqual(core.prepare(0).map(v => v.buttons), [8, 4, 8]);
  core.commit(0);
  core.submit(2, 1, input(8));
  core.retire(2, 1);
  for (let frame = 1; frame < 20; frame++) {
    core.submit(0, frame, input());
    core.submit(1, frame, input());
    core.submit(2, frame, input()); // Replace the departed seat's buffered input.
    assert.deepEqual(core.prepare(frame).map(v => v.buttons), [0, 0, 0]);
    core.commit(frame);
  }
});

test('th04 predicts held buttons but never repeats direct touch movement', t => {
  const core = start(t, 2);
  const touch = {...input(32), mode: 4, x: 123, y: -45};
  core.submit(0, 0, input());
  core.submit(1, 0, touch);
  assert.deepEqual(core.prepare(0)[1], touch);
  core.commit(0);
  core.submit(0, 1, input());
  assert.deepEqual(core.prepare(1)[1], input(32));
});
