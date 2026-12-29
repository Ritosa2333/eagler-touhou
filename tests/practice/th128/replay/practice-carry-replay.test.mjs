import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeReplay, encodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import {
  attachThprac128Replay,
  readThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { replayFile } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
test('continued stage RPY carries exact native initial header and RNG prefix without coercing original menu defaults', () => {
  const d = decodeReplay(replayFile()),
    h = d.stages[0].rawHeader,
    v = new DataView(h.buffer, h.byteOffset, h.byteLength);
  v.setUint32(12, 234567, true);
  v.setUint32(128, 32100, true);
  v.setUint32(132, 12345, true);
  v.setFloat32(136, 5432.25, true);
  const initial = {
      header: [...h].map((n) => n.toString(16).padStart(2, '0')).join(''),
      power: 4321,
      gameCalls: 45678,
      displaySeed: 32100,
      displayCalls: 90123,
    },
    s = createThprac128Session({ stage: 0, section: 0 }),
    id = { coreSHA256: '1'.repeat(64), resourceSHA256: '2'.repeat(64) };
  const b = attachThprac128Replay(encodeReplay(d), s, { ...id, initial });
  const m = readThprac128Replay(b, id);
  assert.deepEqual(m.initial, initial);
  assert.deepEqual(decodeReplay(b).rawPayload, decodeReplay(encodeReplay(d)).rawPayload);
  const p = new Thprac128ReplayPlayback(b, 0, id);
  assert.equal(typeof p.prepareNativeStage, 'function');
});
