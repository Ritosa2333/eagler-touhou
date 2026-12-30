import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectCoopReplay} from '../../ports/th05-mp/web/coop-replay.mjs';
import {createMultiplayer} from '../../ports/th05-mp/web/multiplayer.mjs';

test('TH05 replay and spectator consumers see the corrected checkpoint on a waiting tick', async t => {
  const packets = [], saved = [], errors = [];
  const channel = {
    readyState: 'open',
    send(text) {
      const data = JSON.parse(text);
      if (data.type === 'timing') data.type = 'timing-ack';
      else if (data.type === 'input') return channel.onmessage({data: text});
      else if (!['hello', 'proposal'].includes(data.type)) return;
      queueMicrotask(() => channel.onmessage({data: JSON.stringify(data)}));
    },
  };
  const transport = {
    connect: () => channel.onopen(), channelFor: () => channel, close() {},
    beginSpectatorSession() {}, sendSpectator: bytes => packets.push(bytes),
    stopSpectator: () => errors.push('spectator stopped'),
  };
  const heap = new Uint8Array(360);
  const view = new DataView(heap.buffer);
  view.setUint32(0, 0x35535631, true);
  view.setInt32(4, 2, true);
  let next = 0, confirmed = -1, serial = 0;
  const ticks = [
    // advanced, simulated cursor, committed input, stage revision
    [1, 1, 0, 0], [1, 2, 0, 0], [1, 3, 0, 0],
    [0, 2, 0, 1], // partial replay, no publication
    [0, 3, 2, 1], // correction complete, next input unavailable
    [1, 4, 3, 1],
  ];
  const module = {
    HEAPU8: heap, _th05_spectator_state: () => 0, _th05_spectator_size: () => heap.length,
    _th05_spectator_serial: () => serial, _th05_coop_start_stock: () => 1, _th05_coop_display() {},
    _th05_coop_finished: () => false, _th05_net_reset: () => 1, _th05_net_input: () => 1,
    _th05_net_stat: id => id === 5 ? next : 0, _th05_net_close() {},
    _th05_net_confirmed: () => confirmed,
    _th05_net_advance() {
      let advanced;
      [advanced, next, confirmed, serial] = ticks.shift();
      view.setInt32(8, serial, true);
      return advanced;
    },
  };
  let samples = 0;
  const session = createMultiplayer({
    netplayMode: 'lan', netplayPlayerCount: 2, netplayPlayer: 0,
    netplayUrl: 'ws://localhost/?room=room&run=run&member=host',
    netplaySeed: 1, netplayDifficulty: 1, netplayAdonisMode: 0,
    netplayLoadouts: [{character: 0, shot: 0}, {character: 0, shot: 0}],
  }, {
    module, transportFactory: () => transport, fail: error => errors.push(error),
    setTimer: (fn, ms) => setTimeout(fn, ms > 1000 ? 1000 : 1),
    emit: (_, info) => { if (info?.replaySaveError) errors.push(info.replaySaveError); },
    sample: () => [++samples, 0, 0, 0], saveReplay: bytes => saved.push(bytes),
  });
  t.after(() => session.close());
  await session.start();
  while (ticks.length) {
    session.advance();
    await Promise.resolve();
    if (ticks.length === 2) {
      assert.equal(session.recovering, true);
      assert.deepEqual(errors, []);
      assert.equal(packets.length, 2);
    }
  }
  session.close();
  assert.deepEqual(errors, []);
  assert.equal(samples, 4);
  assert.equal(saved.length, 1);
  const {stages} = inspectCoopReplay(saved[0]);
  assert.deepEqual(stages.map(s => [s.id, s.frames]), [[1, 3], [2, 1]]);
  const rows = [];
  assert.deepEqual(packets.map(bytes => {
    const view = new DataView(bytes.buffer);
    if (bytes[2] === 'S'.charCodeAt(0)) return ['stage', view.getUint32(20, true)];
    rows.push(...bytes.subarray(24));
    return ['input', view.getUint32(16, true)];
  }), [['stage', 0], ['input', 0], ['input', 1], ['input', 2], ['stage', 3], ['input', 3]]);
  assert.deepEqual(rows, stages.flatMap(s => Array.from(s.inputs)));
});
