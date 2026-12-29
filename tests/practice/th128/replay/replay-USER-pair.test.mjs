import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeReplay, encodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import {
  attachThprac128Replay,
  readThprac128Replay,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { replayFile } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
test('literal ordinary USER pair survives a third source-defined PRAC block, including opaque names and padding', () => {
  const d = decodeReplay(replayFile()),
    v = new DataView(d.stages[0].rawHeader.buffer);
  v.setUint32(128, 100000, true);
  v.setUint32(132, 30000, true);
  function block(kind, data) {
    const raw = new Uint8Array(12 + data.length),
      w = new DataView(raw.buffer);
    w.setUint32(0, 0x52455355, true);
    w.setUint32(4, raw.length, true);
    w.setUint32(8, kind, true);
    raw.set(data, 12);
    return { headerRaw: raw.slice(0, 12), data: raw.slice(12), kind, raw };
  }
  d.userBlocks = [block(0, Uint8Array.of(0x41, 0x42, 0, 0)), block(1, Uint8Array.of(0x43, 0, 0, 0))];
  const original = encodeReplay(d),
    before = decodeReplay(original),
    session = createThprac128Session({ ice_area: 0 }),
    identity = { coreSHA256: '1'.repeat(64), resourceSHA256: '2'.repeat(64) },
    file = attachThprac128Replay(original, session, identity),
    after = decodeReplay(file);
  assert.equal(after.userBlocks.length, 3);
  assert.equal(after.userBlocks[2].kind, 0x43415250);
  assert.deepEqual(after.userBlocks[0].raw, before.userBlocks[0].raw);
  assert.deepEqual(after.userBlocks[1].raw, before.userBlocks[1].raw);
  assert.deepEqual(after.rawPayload, before.rawPayload);
  assert.deepEqual(readThprac128Replay(file, identity).session.params, session.params);
  assert.deepEqual(encodeReplay(after), file);
});
