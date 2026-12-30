import assert from 'node:assert/strict';
import test from 'node:test';
import {createFrameTimeline} from '../../../../ports/th128-mp/runtime/frame-driver.mjs';
import {makeCoopRules} from '../../../../ports/th128-mp/runtime/coop-rules.mjs';
import {createCoopLockstep} from '../../../../ports/th128-mp/runtime/coop-lockstep.mjs';
import {createTimeline} from './timeline.mjs';
import {runWasiFrames, wasiCompiler} from '../../../runtime/frame-driver.mjs';

// Public CI already has WASI. Compare the real C++ frame history with the
// independent model even when the release peer was not built for this run.
let frames;
if (!process.env.TH128_TEST_PEER && wasiCompiler) {
  const symbols = ['create', 'close', 'put', 'prepare', 'buttons', 'finish', 'dirty', 'rewind', 'confirmed']
    .map(name => 'th128_frames_' + name);
  const api = await runWasiFrames({
    title: 'ports/th128-mp', source: 'ports/th128-mp/transport/frames.cpp', standard: 'c++20', symbols,
  });
  frames = Object.fromEntries(symbols.map(name => ['_' + name, api[name]]));
}

function makeRules(players, inputDelay, rollbackWindow) {
  return makeCoopRules({
    schema:'th128-coop/1', mode:'same-stage-coop', matchId:'frame-bridge', epoch:1,
    players, inputDelay, rollbackWindow, seed:42, difficulty:1, challengeMode:false,
    route:'A', coreSHA256:'8'.repeat(64), resourceSHA256:'9'.repeat(64),
  });
}

test('a missing or old player module does not silently run another scheduler', async () => {
  const rules = makeRules(2, 0, 2);
  const engine = {step(){},checkpoint(){},restore(){},release(){},close(){}};
  assert.throws(() => createFrameTimeline({}, {rules,localSeat:0}), /lacks the frame driver/);
  await assert.rejects(createCoopLockstep({rules, localSeat:0, engine, send(){}}), /Missing co-op frame driver/);
});

// Include every local seat, the neutral lead-in and more than two history wraps.
// Frames arrive early, just after a step, or behind a newer exact frame.
async function play(rules, localSeat) {
  const {players, inputDelay, rollbackWindow} = rules;
  const seats = Array.from({length:players}, (_, seat) => seat);
  const controls = (frame, seat) => frame < inputDelay ? 0 : [1, 16, 512, 32, 0, 763, 128][(frame + seat) % 7];
  const digest = (before, keys) => keys.reduce((v, key) => (Math.imul(v, 31) + key) | 0, before);
  let hello, sent = 0, committed = 0, restores = 0, stalls = 0, world = 0, stable = 0, barrier = false;
  const saved = new Set(), inbox = [];
  const engine = {
    requiresConfirmedFrame: () => barrier,
    checkpoint() { const entry = {world}; saved.add(entry); return entry; },
    release(token) { assert.ok(saved.delete(token)); },
    restore(token) { assert.ok(saved.has(token)); world = token.world; restores++; },
    step(row) { return world = digest(world, row.inputs.map(x => x.held)); },
    close() { assert.equal(saved.size, 0); },
  };
  const round = await createCoopLockstep({
    rules, localSeat, engine, createTimeline: options => createTimeline(options, frames),
    send(packet) {
      if (packet.kind === 'ready') hello = packet;
      else assert.equal(packet.frame, inputDelay + sent++);
    },
    onConfirmed({frame, inputs}, effect) {
      assert.equal(frame, committed++);
      const keys = seats.map(seat => controls(frame, seat));
      for (const seat of seats) {
        const previous = controls(frame - 1, seat);
        const {held, pressed, released} = inputs[seat];
        assert.equal(held, keys[seat]);
        assert.equal(pressed, held & ~previous);
        assert.equal(released, previous & ~held);
      }
      stable = digest(stable, keys);
      assert.equal(effect, stable);
    },
  });
  function deliver(tick) {
    for (let i = inbox.length - 1; i >= 0; i--) {
      if (inbox[i].due > tick) continue;
      const [packet] = inbox.splice(i, 1);
      round.receive(packet, packet.seat);
      if (!(packet.frame % 41)) round.receive(packet, packet.seat);
    }
    round.flush();
  }
  try {
    round.announce();
    for (const seat of seats) if (seat !== localSeat) round.receive({...hello, seat}, seat);
    const end = 600;
    for (let tick = 0; round.status().next < end; tick++) {
      assert.ok(tick < end * 5);
      const {next} = round.status();
      if (round.needsSample()) {
        const frame = next + inputDelay;
        assert.ok(round.sample(controls(frame, localSeat)));
        for (const seat of seats) if (seat !== localSeat)
          inbox.push({...hello, kind:'input', seat, frame, keys:controls(frame,seat),
            due:tick + inputDelay + (frame * 3 + seat) % 5});
      }
      deliver(tick);
      barrier = next % 23 === 17;
      const exact = next % 31 === 8;
      if (!round.advance({allowPrediction:!exact})) stalls++;
      else if (exact || barrier) assert.equal(committed, next + 1);
      assert.ok(saved.size <= rollbackWindow);
    }
    deliver(Infinity);
    assert.equal(committed, end);
    assert.equal(sent, end);
    assert.equal(world, stable);
    assert.equal(saved.size, 0);
    assert.ok(stalls);
    assert.equal(restores > 0, rollbackWindow !== 0);
  } finally { round.close(); }
}

const driver = process.env.TH128_TEST_PEER ? 'author peer' : frames ? 'WASI' : 'model';
for (const players of [2, 3]) test(players + 'P reordered packets, stage barriers and committed effects (' + driver + ')', async () => {
  for (const delay of [0, 2, 8]) for (const window of [0, 1, 2])
    for (let seat = 0; seat < players; seat++) await play(makeRules(players, delay, window), seat);
});
