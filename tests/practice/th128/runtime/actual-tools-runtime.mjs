import fs from 'node:fs';
import { start, check, counts, raw, wasmBinary, output } from './production-core.mjs';
import { sha } from '../resources/source.mjs';
import assert from 'node:assert/strict';
import { createThprac128Recorder } from '../../../../ports/th128/site/runtime/thprac128-recording.mjs';
import {
  readThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { createThprac128Tools } from '../../../../ports/th128/site/runtime/thprac128-tools.mjs';
import { OwnedReplayStore } from '../../../../ports/th128/site/runtime/sound.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
const c = {
  name: 'A1stage3chapter2',
  params: {
    stage: 2,
    section: 10302,
    score: 1234567899,
    motivation: 54321,
    perfect_freeze: 12345,
    ice_power: 6789,
    ice_area: 800,
  },
  rank: 1,
  root: 'st_a1_3.ecl',
  message: 'st_a1_3.msg',
  group: 6,
};
const evidence = [],
  identity = { coreSHA256: sha(wasmBinary), resourceSHA256: sha(raw) };
let recordedFile = null,
  projection = null;
for (const withTools of [false, true]) {
  for (const mode of ['record', 'playback']) {
    const { m, s, receipt, log, call } = await start(c);
    const project = (s) => ({
      frame: s.frame,
      spawns: s.spawns,
      rngCalls: s.rngCalls,
      playerX: s.playerX,
      playerY: s.playerY,
      scoreRaw: s.scoreRaw,
      motivationRaw: s.motivationRaw,
      perfectCharge: s.perfectCharge,
      powerRaw: s.powerRaw,
      cumulativeFrozenArea: s.cumulativeFrozenArea,
      playerAnimation: s.playerAnimation,
      playerWindow: s.playerWindow,
    });
    if (mode === 'record') {
      const tools = withTools ? createThprac128Tools(m, s, { isCurrent: () => true }) : null;
      tools?.setMask(65);
      tools?.setSpeed({ fps: 120, slow: 15, fast: 2, free: false });
      const owner = createThprac128Recorder(m, s, identity, {
          seconds: 10,
          isCurrent: () => true,
          ...(withTools ? { tools: (frames) => tools.history(frames) } : {}),
        }),
        packets = [
          [16, 16, 0],
          [16, 0, 0],
          [0, 0, 16],
        ];
      for (let i = 0; i < packets.length; i++) {
        if (i === 1) tools?.setMask(16);
        if (i === 2) tools?.setMask(0);
        owner.clock(10 + (i + 1) / 60, 60);
        call('_th128_world_input', packets[i]);
        call('_th128_world_tick', []);
      }
      const native = JSON.parse(m.UTF8ToString(m._th128_world_state()));
      projection = project(native);
      check(
        projection.frame === 3 && Number.isFinite(projection.playerY) && projection.playerY < 400,
        'actual three movement ticks',
      );
      recordedFile = owner.capture(1281268800n, new TextEncoder().encode('TEST    '));
      const metadata = readThprac128Replay(recordedFile, identity);
      check(
        metadata.frames === 3 && metadata.stage === 3 && metadata.session.params.section === 10302,
        'actual native RPY metadata roundtrip',
      );
      if (withTools) {
        assert.deepEqual(metadata.tools.events, [
          [0, 65],
          [1, 16],
          [2, 0],
        ]);
        assert.equal(metadata.tools.speed[0][1].fps, 120);
        tools.close();
      }
      owner.close();
      const idb = createReplayIDB(),
        store = new OwnedReplayStore(idb),
        saved = await store.saveThprac(7, recordedFile, { expectedDigest: null, isCurrent: () => true });
      check(
        saved.strictDurability && saved.strictFullReadback,
        'actual file strict synthetic transaction readback',
      );
      store.close();
      const reopened = new OwnedReplayStore(idb);
      recordedFile = await reopened.export(7);
      check(sha(recordedFile) === saved.digest, 'stored full RPY reopens unchanged');
      reopened.close();
      evidence.push({
        withTools,
        mode,
        receipt,
        projection,
        recordFrames: 3,
        fileBytes: recordedFile.length,
        fileSHA256: sha(recordedFile),
        metadata,
      });
    } else {
      const owner = new Thprac128ReplayPlayback(recordedFile, 7, identity);
      owner.bindNativeStage(m);
      check(
        m._th128_world_input(16, 16, 0) === 0 && m._th128_world_set_debug_infinite_respawn(1) === 0,
        'actual native playLock rejects live inputs and assist toggle',
      );
      if (withTools) {
        const tools = createThprac128Tools(m, s, { isCurrent: () => true, playback: true, history: owner.tools });
        check(m._th128_world_thprac_tools_set(1, tools.generation) === 0, 'actual native tools setter playLock');
        assert.throws(() => tools.setSpeed({ fps: 180 }), /playLock/);
        for (let i = 0; i < 3; i++) {
          call('_th128_world_tick', []);
          check(tools.snapshot().mask === [65, 16, 0][i], 'actual native scheduled mask applied before tick ' + i);
        }
        tools.close();
      } else for (let n = 0; n < 3; n++) call('_th128_world_tick', []);
      const replayState = owner.snapshot(),
        actual = project(JSON.parse(m.UTF8ToString(m._th128_world_state())));
      assert.deepEqual(actual, projection);
      check(
        replayState.complete && replayState.consumed === 3,
        'actual native playback completed exact recorded history',
      );
      owner.cancel();
      evidence.push({ withTools, mode, receipt, projection: actual, playback: replayState, sameProjection: true });
    }
    check(log.length === 0, 'actual native runtime produced no diagnostics');
  }
}
const result = {
  passed: true,
  ...counts,
  browser: 0,
  GPU: 0,
  physicalAudio: false,
  originalDAT: { bytes: raw.length, sha256: sha(raw) },
  evidence,
  actualTicks: 12,
  storage: 'synthetic-strict-IDB',
};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(counts));
