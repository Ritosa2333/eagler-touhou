// Production Legacy mode. Wait for both pilots to run out of lives, then
// finish each result menu independently without sending more shared inputs.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

// Normal Stage 1, seed 1234 and idle seats 0 and 1. The original instant
// Game Over recorded 2211 inputs, including the last pilot's death step.
const finalFrame = 2210 + 180 - 1;
async function holdTerminalInput(host, until) {
  await host.evaluate(last => {
    const peer = window.__eaglerPeerTransport;
    const receive = peer.receiveBinary;
    const gate = window.th15TerminalGate = {peer, receive, dropped:0};
    // Drop incoming packets within the 12-frame prediction window. The
    // host may approach the final step, but cannot enter its local menu.
    peer.receiveBinary = function (...args) {
      const net = Module._th15_mp_status() >>> 2;
      const confirmed = Module.HEAPU32[net + 4];
      if (confirmed !== 0xffffffff && confirmed >= last - 9) {
        ++gate.dropped;
        return;
      }
      return receive.apply(this, args);
    };
  }, finalFrame);
  try {
    await until('prediction reaching the unconfirmed result', ([p]) =>
      p.screen !== 0 || (p.dropped && p.barrier === finalFrame), 300000);
    await delay(500);
    const state = await host.evaluate(readState);
    assert(state.dropped > 0);
    assert.equal(state.barrier, finalFrame);
    assert.equal(state.next, finalFrame);
    assert(state.confirmed < finalFrame);
    assert.equal(state.retired, 0);
    assert.equal(state.screen, 0);
    return state;
  } finally {
    await host.evaluate(() => {
      const {peer, receive} = window.th15TerminalGate;
      peer.receiveBinary = receive;
      delete window.th15TerminalGate;
    });
  }
}

function readState() {
  const result = Module._th15_mp_result_status() >>> 2;
  const net = Module._th15_mp_status() >>> 2;
  const rollback = Module._th15_mp_rollback_status() >>> 2;
  const [screen, phase, cursor, , letter, , age] = Module.HEAP32.subarray(result, result + 7);
  const status = Module.HEAPU32.subarray(net, net + 24);
  return {screen, phase, cursor, letter, age, title:Module._th15_phase() === 0,
    dropped:window.th15TerminalGate?.dropped, barrier:Module.HEAPU32[rollback + 7],
    next:status[3], confirmed:status[4], retired:status[13], error:status[23]};
}

export async function checkSettlement(page, frames) {
  const players = frames.slice(0, 2);
  async function until(label, ready, timeout = 30000) {
    const end = Date.now() + timeout;
    let state;
    do {
      state = await Promise.all(players.map(frame => frame.evaluate(readState)));
      assert(state.every(p => !p.error), JSON.stringify(state));
      if (ready(state)) return state;
      await delay(200);
    } while (Date.now() < end);
    assert.fail(label + ' timed out ' + JSON.stringify(state));
  }
  // Keep the edge in one page task. A round trip through the test driver
  // between key down and key up can exceed the 26-tick auto-repeat delay.
  const press = (actor, code) => page.evaluate(async ({actor, code}) => {
    const core = document.getElementById('p' + actor).contentWindow.Module;
    const edge = down => rpc(actor, 'keyboard', {code, down});
    const waitForTicks = async () => {
      const target = core._th15_frame() + 2;
      const end = performance.now() + 15000;
      while (core._th15_phase() !== 0 && core._th15_frame() < target) {
        if (performance.now() >= end) throw Error('TH15 result menu stopped advancing');
        await new Promise(requestAnimationFrame);
      }
    };
    await edge(true);
    try {
      await waitForTicks();
    } finally {
      await edge(false);
    }
    await waitForTicks();
  }, {actor, code});
  const ended = p => p.screen === 2 && p.retired && p.next > 0 &&
    p.confirmed !== 0xffffffff && p.confirmed >= p.next - 1;
  const menu = p => ended(p) && p.phase === 6 && p.cursor === 1;
  const predicted = process.env.ROOM_RUNTIME_STALL === '1' ? await holdTerminalInput(players[0], until) : null;
  const result = await until('TH15 Game Over', state =>
    state.every(p => menu(p) || (ended(p) && p.phase === 15 && p.age >= 10)), predicted ? 30000 : 300000);
  assert.equal(result[0].next, finalFrame + 1);
  assert.equal(result[0].next, result[1].next);

  // When the score qualifies, a fresh profile starts on A. Move to End
  // on the original 13-by-7 grid. A remembered name already selects End.
  for (const [actor, p] of result.entries()) {
    if (p.phase === 15) {
      if (p.letter === 0) {
        await press(actor, 'ArrowLeft');
        await press(actor, 'ArrowUp');
      }
      await until('name confirmation', state => state[actor].letter === 90);
      await press(actor, 'KeyZ');
    }
  }
  await until('return selected on both result menus', state => state.every(menu));

  // From Return, moving up must skip Continue and wrap to Replay Save.
  await press(0, 'ArrowUp');
  await until('no Continue or Retry', ([a, b]) => ended(a) && a.phase === 6 && a.cursor === 2 && menu(b));
  await press(0, 'ArrowDown');
  await until('return selected again', state => state.every(menu));

  // The two recordings have different local seat metadata. Compare the
  // chapter index and all recorded inputs after validating both files.
  const recordings = await Promise.all(players.map(frame => frame.evaluate(async () => {
    const bytes = FS.readFile('/save/replay/th15mp_01.rpy');
    const p = Module._malloc(bytes.length);
    try {
      Module.HEAPU8.set(bytes, p);
      if (!Module._th15_mp_replay_validate(p, bytes.length)) throw Error('Invalid TH15 recording');
    } finally {
      Module._free(p);
    }
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const body = bytes.subarray(40 + header.getUint32(24, true));
    return {seat:bytes[21], frames:header.getUint32(32, true),
      inputs:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)))};
  })));
  assert.deepEqual(recordings.map(r => r.seat), [0, 1]);
  for (const r of recordings) assert.equal(r.frames, result[0].next);
  assert.deepEqual(recordings[0].inputs, recordings[1].inputs);

  const returned = () => page.evaluate(() => events.filter(e =>
    e.event === 'room-menu' && e.launchSerial === 1 && e.epoch <= 2).map(e => e.epoch));
  assert.deepEqual(await returned(), []);
  for (const actor of [1, 0]) {
    await press(actor, 'KeyZ');
    await page.waitForFunction(epoch => events.some(e => e.event === 'room-menu' &&
      e.launchSerial === 1 && e.epoch === epoch), {timeout:30000}, actor + 1);
    if (actor === 1) {
      await until('guest returned with host still at results', ([a, b]) => menu(a) && b.title);
      await players[0].waitForFunction(() => window.__eaglerPeerTransport?.disconnected, {timeout:15000});
      await delay(2200);
      assert(menu(await players[0].evaluate(readState)), 'peer departure closed the host result menu');
      assert.deepEqual(await returned(), [2]);
    }
  }
  await until('both titles presented', state => state.every(p => p.title));
  assert.deepEqual(await returned(), [2, 1]);
  const first = await page.evaluate(() => events.filter(e =>
    e.event === 'first-frame' && e.epoch <= 2).map(e => [e.epoch, e.launchSerial]).sort());
  assert.deepEqual(first, [[1, 1], [2, 1]]);
  return {gameOver:true, predicted, frames:result[0].next, confirmed:result.map(p => p.confirmed),
    continueDisabled:true, matchingRecordings:true, guestExitedFirst:true, returnedToRoom:true};
}
