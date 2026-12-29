import assert from 'node:assert/strict';
import test from 'node:test';
import {gameSources, readRuntimeSources} from '../../../tools/ports/runtime-sources.mjs';

const selected = process.env.EAGLER_PORT_CHECK_VARIANT ?? 'both';
const sources = gameSources('th14', readRuntimeSources())
  .filter(({variant}) => selected === 'both' || selected === variant);
assert.ok(sources.length, 'Unknown th14 variant ' + selected);

for (const {directory, variant} of sources) {
  test('th14 ' + variant + ' reserves the next refresh and drops stale frames', async () => {
    const {Th14AsyncRuntime} = await import('../../../' + directory + '/runtimes/th12/portable/sdl/Th14AsyncRuntime.mjs');
    const frames = [], calls = [];
    let finish;
    const module = {ccall(name, _type, _types, args) {
      calls.push([name, ...args]);
      return new Promise(resolve => { finish = resolve; });
    }};
    const runtime = new Th14AsyncRuntime(module, {requestFrame(fn) { frames.push(fn); }});
    const refresh = time => {
      assert.equal(frames.length, 1);
      frames.shift()(time);
    };
    runtime.startFrames(5, 7);
    refresh(10);
    await new Promise(setImmediate);
    refresh(27);
    refresh(44);
    assert.deepEqual(calls, [['th14_async_frame', 5, 10, 7]]);
    finish(1);
    await new Promise(setImmediate);
    assert.equal(calls.length, 1, 'stale refresh dispatched after completion');
    refresh(61);
    await new Promise(setImmediate);
    assert.deepEqual(calls.at(-1), ['th14_async_frame', 5, 61, 7]);
    finish(0);
    await new Promise(setImmediate);
    refresh(78);
    assert.equal(frames.length, 0);
    assert.equal(calls.length, 2);
  });
}
