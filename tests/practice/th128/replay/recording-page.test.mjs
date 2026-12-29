import test from 'node:test';
import assert from 'node:assert/strict';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import { decodeReplay, encodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { replayFile } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
import { createThprac128Recorder } from '../../../../ports/th128/site/runtime/thprac128-recording.mjs';
import { bootPlay } from '../../../runtime/th128/play.mjs';
const identity = { coreSHA256: '1'.repeat(64), resourceSHA256: '2'.repeat(64) };
test('owned native recording adapter clocks actual owner and rejects late generation or closed owner', () => {
  const session = createThprac128Session(),
    calls = [],
    native = {
      active: true,
      generation: 2,
      stage: 1,
      rank: 1,
      seed: 34772,
      frames: 0,
      worldFrame: 0,
      clockPending: false,
    },
    initial = {
      schema: 'th128-thprac-native-state/1',
      active: true,
      stage: 0,
      chapter: 1,
      section: 0,
      phase: 0,
      dlg: false,
      difficulty: 1,
      generation: 2,
      frame: 0,
      nonNormal: true,
      contexts: 15,
      initial: { score: 0, motivation: 100000, perfect_freeze: 30000, ice_power: 10000, ice_area: 3000 },
      actual: { score: 0, motivation: 100000, perfect_freeze: 30000, ice_power: 10000, ice_area: 3000 },
    };
  const m = {
    UTF8ToString: (x) => x,
    _th128_world_prepare_thprac128() {},
    _th128_world_thprac128_state: () => JSON.stringify(initial),
    _th128_world_error: () => '',
    _th128_world_thprac_replay_state: () => JSON.stringify(native),
    _th128_world_thprac_replay_begin: (seconds) => {
      calls.push(['begin', seconds]);
      return 1;
    },
    _th128_world_thprac_replay_clock: (seconds, fps) => {
      calls.push(['clock', seconds, fps]);
      return 1;
    },
  };
  let live = true;
  const owner = createThprac128Recorder(m, session, identity, { seconds: 10, isCurrent: () => live });
  owner.clock(11, 60);
  assert.deepEqual(calls, [
    ['begin', 10],
    ['clock', 11, 60],
  ]);
  native.generation = 3;
  assert.throws(() => owner.clock(12, 60), /generation|owner|identity/i);
  native.generation = 2;
  owner.close();
  assert.throws(() => owner.clock(12, 60), /closed|owner/i);
  assert.equal(calls.length, 2);
});

import { OwnedReplayStore } from '../../../../ports/th128/site/runtime/sound.mjs';
import {
  attachThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
function practiceFile() {
  const d = decodeReplay(replayFile()),
    v = new DataView(d.stages[0].rawHeader.buffer);
  v.setUint32(128, 100000, true);
  v.setUint32(132, 30000, true);
  v.setFloat32(136, 3000, true);
  return attachThprac128Replay(encodeReplay(d), createThprac128Session(), identity);
}
async function pageHarness() {
  const idb = createReplayIDB(),
    store = new OwnedReplayStore(idb);
  const file = practiceFile(),
    captured = [],
    launches = [];
  const { state, saveThpracReplayFromMenu, watchThpracReplayFromMenu } = await bootPlay({
    expose: ['saveThpracReplayFromMenu', 'watchThpracReplayFromMenu'],
    replace: {
      async checkWorld(_start, _load, _fresh, selection) {
        launches.push(selection);
        state.stageSelection = selection;
        state.worldMode = true;
      },
    },
  });
  Object.assign(state, {
    stageCatalog: { stages: [{ id: 1 }] },
    stageSelection: { stage: { id: 1 }, thprac: createThprac128Session() },
    thpracReplayRows: Array(25).fill(null),
    replayStore: store,
    paused: true,
    thpracRecorder: {
      capture(timestamp, name) {
        captured.push({ timestamp, name });
        return file;
      },
      close() {
        captured.push('close');
      },
    },
  });
  return {
    save: (overwrite = false) => saveThpracReplayFromMenu({ slot: 3, name: 'TEST', overwrite }),
    watch: () => watchThpracReplayFromMenu(3),
    state,
    idb,
    store,
    file,
    captured,
    launches,
  };
}
test('actual whole current-page save uses native capture, exact selected CAS slot and full practice file readback', async () => {
  const h = await pageHarness();
  assert.match(await h.save(), /No\.04/);
  const saved = (await h.store.observe())[3];
  assert.deepEqual(saved.bytes, h.file);
  assert.equal(h.captured[0].name.length, 8);
  assert.equal(new TextDecoder().decode(h.captured[0].name), 'TEST    ');
  assert.equal(h.idb.counts.writes, 1);
  await assert.rejects(h.save(), /确认覆盖/);
  await h.save(true);
  assert.equal(h.idb.counts.writes, 1);
  h.store.close();
});
test('actual whole page watch restores file parameters, seed and identity into an owned locked native start', async () => {
  const h = await pageHarness();
  await h.save();
  const owner = await h.watch();
  assert(owner instanceof Thprac128ReplayPlayback);
  assert.equal(owner.playLock, true);
  assert.equal(h.launches.length, 1);
  assert.equal(h.launches[0].thpracReplayIdentity.coreSHA256, identity.coreSHA256);
  assert.equal(h.launches[0].seed, 34772);
  assert.equal(h.state.thpracRecorder, null);
  assert.equal(h.state.replayPlayback, owner);
  h.store.close();
});
test('current-page save refuses a retired owner before any storage mutation', async () => {
  const h = await pageHarness();
  h.state.launcherExited = true;
  await assert.rejects(h.save(), /cancel|owner|abort/i);
  assert.equal(h.idb.counts.writes, 0);
  h.store.close();
});
