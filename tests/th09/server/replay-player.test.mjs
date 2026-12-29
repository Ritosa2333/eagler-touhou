import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntime} from './runtime.mjs';

const {createReplayPlayer} = await loadRuntime('replay-player.mjs');

function playback(t, version) {
  const callbacks = new Map(), states = [], errors = [], starts = [];
  let id = 0, elapsed = 0, displayTime = 0, frame = 0, hash = 17, muted = false;
  const globals = {
    document: {hidden: false},
    requestAnimationFrame(fn) { callbacks.set(++id, fn); return id; },
    cancelAnimationFrame(token) { callbacks.delete(token); },
  };
  let player;
  t.after(() => { if (player?.active) player.close(); });
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, value});
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  // Spend one millisecond per native simulation step. The real playback clock
  // must split every long seek, regardless of how busy the machine is.
  t.mock.method(performance, 'now', () => elapsed);
  const heap = new ArrayBuffer(4096);
  const core = {
    HEAPU8: new Uint8Array(heap), HEAPU32: new Uint32Array(heap),
    _th09_replay_view_info() {
      const round = frame >= 400 ? 2 : frame >= 160 ? 1 : 0;
      this.HEAPU32.set([version, frame, 600, +(frame >= 600), 1, 7, 14, 9, round], 0);
      return 0;
    },
    _th09_file_buffer: () => 1024,
    _th09_play_replay(size) {
      if (this.HEAPU8[1024] === 255) return 0;
      starts.push(Array.from(this.HEAPU8.subarray(1024, 1024 + size)));
      frame = 0;
      hash = 17;
      return 1;
    },
    _th09_replay_view_step() {
      elapsed++;
      hash = (Math.imul(hash, 31) + (frame++ * 13) % 31) >>> 0;
      return 1;
    },
    _th09_replay_view_silent(value) { muted = !!value; },
    _th09_loop_stop() {}, _th09_loop_pause() {}, _th09_game_draw() {}, _th09_audio_pump() {}, _th09_suspend() {},
  };
  player = createReplayPlayer({core, onState: s => states.push(s), onError: e => errors.push(e)});

  function draw() {
    assert.equal(callbacks.size, 1);
    const [[token, callback]] = callbacks;
    callbacks.delete(token);
    callback(displayTime += 17);
    assert.deepEqual(errors, []);
  }

  function seekPaused(target) {
    player.control('seek', target);
    let draws = 0;
    while (player.state().seeking) {
      const previous = frame;
      draw();
      draws++;
      assert.ok(frame > previous && frame <= target, `seek advanced ${previous} -> ${frame} towards ${target}`);
      assert.equal(player.state().paused, true);
      assert.equal(muted, player.state().seeking);
    }
    assert.equal(frame, target);
    assert.ok(draws > 1, 'long seeks must yield between callbacks');
    return hash;
  }
  return {player, draw, seekPaused, starts, states, callbacks};
}

test('a paused seek yields, rewinds from owned bytes and survives a rejected switch', t => {
  const {player, draw, seekPaused, starts, states, callbacks} = playback(t, 1);
  const bytes = Uint8Array.of(1, 9);
  player.play('replay/th9_01.rpy', bytes);
  bytes.fill(255); // The caller reuses the import buffer after handing it over.
  player.control('pause');
  const expected = seekPaused(320);
  seekPaused(90);
  assert.equal(seekPaused(320), expected);
  assert.deepEqual(starts, [[1, 9], [1, 9]]);
  for (let i = 0; i < 10; i++) draw();
  assert.equal(player.state().frame, 320);
  assert.ok(states.some(s => s.path === 'replay/th9_01.rpy' && s.frame === 320));

  player.play('replay/th9_02.rpy', Uint8Array.of(2));
  assert.equal(player.state().frame, 1);
  assert.equal(starts.length, 3);
  assert.equal(callbacks.size, 1);
  assert.throws(() => player.play('bad', Uint8Array.of(255)));
  assert.equal(player.state().path, 'replay/th9_02.rpy');
  player.control('pause');
  seekPaused(90);
  seekPaused(40);
  assert.deepEqual(starts.at(-1), [2]);
  player.close();
  assert.equal(callbacks.size, 0);
  assert.equal(player.active, false);
});

test('JSON markers appear immediately and observed round boundaries survive rewind', t => {
  const {player, seekPaused} = playback(t, 2);
  const match = {schema: 'eagler-touhou/th09-match-replay/1', names: ['a', 'b'], startedAt: 1,
    frames: 600, winner: 0, roundStarts: [0, 160, 400]};
  player.play('new.rpy', Uint8Array.of(1), match);
  assert.deepEqual(player.state().roundStarts, [0, 160, 400]);
  assert.equal(player.state().left, 7);
  assert.equal(player.state().right, 14);
  player.play('offset.rpy', Uint8Array.of(1), {...match, roundStarts: [0, 161, 401]});
  player.control('pause');
  seekPaused(500);
  assert.deepEqual(player.state().roundStarts, [0, 160, 400], 'observed boundaries replace stale metadata');

  player.play('retail.rpy', Uint8Array.of(2));
  assert.deepEqual(player.state().roundStarts, [0]);
  player.control('pause');
  seekPaused(500);
  assert.deepEqual(player.state().roundStarts, [0, 160, 400]);
  seekPaused(90);
  assert.deepEqual(player.state().roundStarts, [0, 160, 400]);
  assert.throws(() => player.play('bad.rpy', Uint8Array.of(255)));
  assert.equal(player.state().path, 'retail.rpy');
  assert.deepEqual(player.state().roundStarts, [0, 160, 400]);
  player.play('other.rpy', Uint8Array.of(3));
  assert.deepEqual(player.state().roundStarts, [0]);
});
