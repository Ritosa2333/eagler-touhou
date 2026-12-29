import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { nativeReplayToFile, OwnedReplayStore } from '../../../../ports/th128/site/runtime/sound.mjs';
import { decodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import {
  attachThprac128Replay,
  readThprac128Replay,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
const [original, out, wasm] = process.argv.slice(2),
  sha = (b) => createHash('sha256').update(b).digest('hex'),
  source = {
    coreSHA256: sha(fs.readFileSync(wasm)),
    resourceSHA256: '38be25a5f1b0bf5e88dd7f66e34e295338d6bb968794a1ff587337f46b3db045',
  },
  reports = [];
for (const name of ['first', 'second']) {
  const prior = original + '/' + name,
    raw = new Uint8Array(fs.readFileSync(prior + '.native')),
    packet = new Uint8Array(fs.readFileSync(prior + '.initial')),
    v = new DataView(packet.buffer),
    decoded = decodeReplay(nativeReplayToFile(raw));
  const initial = {
    header: [...packet.subarray(0, 144)].map((n) => n.toString(16).padStart(2, '0')).join(''),
    power: v.getUint32(144, true),
    gameCalls: v.getUint32(148, true),
    displaySeed: v.getUint32(152, true),
    displayCalls: v.getUint32(156, true),
  };
  const session = createThprac128Session(
    {
      stage: decoded.stages[0].stage - 1,
      section: 0,
      score: 1234567890,
      motivation: 54321,
      perfect_freeze: 30000,
      ice_power: 6789,
      ice_area: 800,
    },
    1,
  );
  const file = attachThprac128Replay(nativeReplayToFile(raw), session, { ...source, initial });
  const idb = createReplayIDB(),
    store = new OwnedReplayStore(idb),
    saved = await store.saveThprac(12, file, { expectedDigest: null, isCurrent: () => true });
  assert(saved.strictFullReadback && saved.strictDurability);
  store.close();
  const reopened = new OwnedReplayStore(idb),
    readback = await reopened.export(12);
  assert.equal(sha(readback), sha(file));
  const metadata = readThprac128Replay(readback, source),
    d = decodeReplay(readback);
  assert.deepEqual(metadata.initial, initial);
  assert.deepEqual(d.rawPayload, decoded.rawPayload);
  reopened.close();
  const rebuilt = new Uint8Array(36 + d.rawPayload.length);
  rebuilt.set(d.header.raw);
  rebuilt.set(d.rawPayload, 36);
  const restored = new Uint8Array(160);
  restored.set(Uint8Array.from(metadata.initial.header.match(/../g), (h) => parseInt(h, 16)));
  const w = new DataView(restored.buffer);
  [
    metadata.initial.power,
    metadata.initial.gameCalls,
    metadata.initial.displaySeed,
    metadata.initial.displayCalls,
  ].forEach((n, i) => w.setUint32(144 + i * 4, n, true));
  assert.deepEqual(restored, packet);
  fs.writeFileSync(out + '/' + name + '.rpy', readback, { flag: 'wx' });
  fs.writeFileSync(out + '/' + name + '.native', rebuilt, { flag: 'wx' });
  fs.writeFileSync(out + '/' + name + '.initial', restored, { flag: 'wx' });
  fs.copyFileSync(prior + '.projection', out + '/' + name + '.projection', fs.constants.COPYFILE_EXCL);
  reports.push({
    name,
    stage: metadata.stage,
    frames: metadata.frames,
    fileBytes: file.length,
    fileSHA256: sha(file),
    nativePayloadExact: true,
    initial160Exact: true,
    strictSyntheticIDBreopen: true,
    storage: 'explicit synthetic strict transaction seam',
    toolsTimelineScope: 'not re-certified in this purpose',
  });
}
fs.writeFileSync(
  out + '/bridge.json',
  JSON.stringify({ passed: true, source, reports, Worlds: 0, Factories: 0 }, null, 2) + '\n',
  { flag: 'wx' },
);
console.log(JSON.stringify({ passed: true, reports }));
