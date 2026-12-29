// Inject the small held-button model explicitly into standalone tests. With a
// built author peer, run every operation against its production WASM as well.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFrameTimeline} from '../../../../ports/th128-mp/runtime/frame-driver.mjs';
import {readCoopPeerBuild} from '../../../../ports/th128-mp/tools/build-coop-peer.mjs';

async function loadPeer(dir) {
  readCoopPeerBuild(dir);
  const factory = (await import(pathToFileURL(join(dir, 'author-peer.mjs')))).default;
  return factory({wasmBinary: readFileSync(join(dir, 'author-peer.wasm'))});
}

const peer = process.env.TH128_TEST_PEER && await loadPeer(resolve(process.env.TH128_TEST_PEER));

function reference({rules, localSeat}) {
  const {players, inputDelay, rollbackWindow} = rules;
  const raw = new Map(), used = new Map(), neutral = Array(players).fill(0);
  for (let frame = 0; frame < inputDelay; frame++) raw.set(frame, neutral);
  let exact = inputDelay - 1, next = 0, decision, dirty = -1;
  return {
    put(frame, seat, keys) {
      if (!raw.has(frame)) raw.set(frame, Array(players).fill(null));
      raw.get(frame)[seat] = keys;
      if (used.has(frame) && used.get(frame)[seat] !== keys && (dirty === -1 || frame < dirty))
        dirty = frame;
      while (raw.has(exact + 1) && !raw.get(exact + 1).includes(null)) exact++;
    },
    prepare(frame, confirmedOnly) {
      assert.equal(frame, next);
      if (frame > exact + (confirmedOnly ? 0 : rollbackWindow) || raw.get(frame)?.[localSeat] == null)
        return null;
      const previous = used.get(frame - 1) ?? neutral;
      return decision = raw.get(frame).map((held, seat) => held ?? previous[seat]);
    },
    finish(frame) {
      assert.equal(frame, next++);
      used.set(frame, decision);
      raw.delete(frame - 256);
      used.delete(frame - 256);
    },
    dirty: () => dirty,
    rewind(frame) {
      assert.equal(frame, dirty);
      dirty = -1;
      while (next > frame) used.delete(--next);
    },
    confirmed: () => Math.min(exact, next - 1),
    close() { used.clear(); raw.clear(); },
  };
}

export function createTimeline(options, module = peer) {
  const model = reference(options);
  if (!module) return model;
  const actual = createFrameTimeline(module, options);
  return Object.fromEntries(Object.keys(model).map(name => [name, (...args) => {
    const result = actual[name](...args);
    assert.deepEqual(result, model[name](...args), 'TH128 ' + name + '(' + args + ')');
    return result;
  }]));
}
