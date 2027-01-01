import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {nodeHostExecutable} from '../../launcher/lib/node-runtime.mjs';

export function checkTh143Host(directory, check) {
  const owner = resolve(import.meta.dirname, '../..', directory);
  const ran = execFileSync(nodeHostExecutable(), [import.meta.filename, owner, check], {
    encoding: 'utf8', windowsHide: true, stdio: 'pipe', timeout: 15000,
  });
  assert.equal(ran, check);
}

const checks = {
  async 'ordinary-clock'({command, tick, canvas, runtime}) {
    let count = 0;
    runtime._boot_step = () => ++count;
    await command('configure', {music: 'none', options: {limitPresentationTo60: false}});
    await command('launch');
    function wake(now) {
      const before = count;
      tick(now);
      return count - before;
    }
    const frame = 1000 / 60;
    assert.equal(wake(0), 0);
    assert.deepEqual([100, 100, 100 + frame, 100 + frame, 125, 100 + 2 * frame].map(wake), [1, 0, 1, 0, 0, 1]);
    assert.equal(canvas.draws, 7);
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    document.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual([3100, 3100 + frame].map(wake), [0, 1]);
  },

  async 'ordinary-clock-rounded'({command, tick, canvas, runtime}) {
    let steps = 0;
    runtime._boot_step = () => ++steps;
    await command('configure', {music: 'none', options: {limitPresentationTo60: true}});
    await command('launch');
    tick(0);
    let start = 0;
    for (const hz of [60, 120, 144]) for (const units of [1, 10]) {
      const before = steps;
      for (let i = 1; i <= hz; i++) {
        const now = start + Math.round(i * 1000 * units / hz) / units;
        const previous = steps;
        tick(now);
        assert.ok(steps - previous <= 1);
        const after = steps;
        tick(now);
        assert.equal(steps, after);
      }
      assert.equal(steps - before, 60, hz + ' Hz with rounded timestamps');
      assert.equal(canvas.draws, steps);
      start += 1000;
    }
    const before = steps;
    tick(start + 16);
    tick(start + 32);
    assert.equal(steps, before + 1);
    tick(start + 33);
    assert.equal(steps, before + 2);
    runtime._stage_replay_mode = () => 2;
    await command('keyboard', {code: 'ControlLeft', down: true});
    tick(start + 33 + 1000 / 60);
    assert.equal(steps, before + 10, 'an early ordinary tick cannot reduce replay fast-forward');
    runtime._stage_replay_mode = () => 0;
    await command('keyboard', {code: 'ControlLeft', down: false});
    tick(start + 33 + 1000 / 60);
    assert.equal(steps, before + 10);
    tick(start + 33 + 2000 / 60);
    assert.equal(steps, before + 11);
  },

  async 'recording-clock'({command, tick, canvas, runtime}) {
    let count = 0;
    runtime._boot_step = () => ++count;
    runtime._stage_replay_mode = () => 1; // Recording live input still uses the ordinary clock.
    await command('configure', {music: 'none', options: {limitPresentationTo60: true}});
    await command('launch');
    tick(1000);
    tick(1100);
    tick(1100);
    assert.equal(count, 1);
    assert.equal(canvas.draws, 1);
    runtime._stage_replay_mode = () => 2;
    await command('keyboard', {code: 'ControlLeft', down: true});
    tick(1100 + 1000 / 60);
    assert.equal(count, 9, 'explicit replay fast-forward still advances eight complete steps');
    assert.equal(canvas.draws, 2);

    // A camera request must be drawn before the rest of that fast-forward batch.
    const camera = runtime.HEAP32.subarray(-5);
    runtime._stage_camera_state = () => camera.byteOffset;
    runtime._boot_step = () => { if (++count === 12) camera[4]++; };
    tick(1100 + 2000 / 60);
    assert.equal(count, 12);
    assert.equal(canvas.draws, 3);
    tick(1100 + 2000 / 60);
    assert.equal(count, 17);
  },

  async 'recording-presentation'({command, tick, runtime}) {
    const fps = [];
    runtime._stage_replay_mode = () => 1;
    runtime._stage_replay_fps = value => fps.push(value);
    await command('configure', {music: 'none', options: {limitPresentationTo60: false}});
    await command('launch');
    tick(0);
    // Repainting at the same time cannot count as another recorded frame.
    for (let i = 0; i <= 25; ++i) {
      tick(20 + i * 40);
      tick(20 + i * 40);
    }
    assert.equal(fps.at(-1), 25);

    // Rebase the measurement window on resume, excluding the time hidden.
    Object.defineProperty(performance, 'now', {value: () => 10000, configurable: true});
    try {
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      document.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      delete performance.now;
    }
    for (let i = 0; i <= 20; ++i) tick(10000 + i * 50);
    tick(11000);
    assert.equal(fps.at(-1), 19, 'the first callback primes the clock and the last closes the interval');
  },

  async 'runtime-protocol'({identity, messages, send, command, accepted, transfer, touch, screen, tick}) {
    const {RUNTIME_PROTOCOL_COMMANDS, RUNTIME_PROTOCOL_EVENTS} = await import('../../launcher/lib/contracts/runtime-protocol.mjs');
    const invalid = {request: 'ignored', command: 'configure', music: 'none'};
    send({...invalid, epoch: 14});
    send({...invalid, game: 'th13'});
    send({...invalid, protocol: 'invalid'});
    send(invalid, {});
    send(invalid, undefined, 'https://old.invalid');
    assert.ok((await command('launch', {}, false)).error);
    assert.ok(!messages.some(message => message.request === invalid.request));

    await command('configure', {music: 'none', options: {touchEnabled: true}});
    const path = 'th143.cfg';
    const bytes = [...new TextEncoder().encode('{"version":1,"music":42,"effects":31}')];
    await command('write', {path, bytes});
    assert.deepEqual((await command('read', {path})).bytes, bytes);
    assert.ok((await command('list')).files.some(file => file.path === path));
    await command('remove', {path});
    assert.ok((await command('read', {path}, false)).error);
    await transfer();
    await command('launch');
    tick();
    send({command: 'read', path});
    await command('keyboard', {code: 'KeyZ', down: true});
    await command('keyboard-clear');
    await command('touch-controls', {controls: {fireEnabled: true}});
    await touch('down', 200);
    await command('touch-cancel');
    await command('sync');
    screen[0] = 10;
    tick(1100);
    await command('sync');

    assert.ok(messages.find(m => m.event === 'error')?.message);
    assert.equal(messages[0].event, 'ready');
    assert.deepEqual(messages.filter(m => m.event === 'first-frame').map(m => m.draws), [1]);
    for (const name of RUNTIME_PROTOCOL_COMMANDS) assert.ok(accepted.has(name), name);
    for (const event of RUNTIME_PROTOCOL_EVENTS) assert.ok(messages.some(m => m.event === event), event);
    for (const message of messages) {
      for (const [key, value] of Object.entries(identity)) assert.equal(message[key], value);
    }
  },

  async 'native-gamepad'({launch, held, identity, location, tick}) {
    await launch();
    const pad = {
      ...identity, origin: location.origin, schema: 'eagler-touhou/gamepad-input/1',
      enabled: () => true, clear() {}, sample: seat => seat === 0 ? 1 | 4 | 32 : 0,
    };
    globalThis.__eaglerGamepadMapping = pad;
    pad.epoch--;
    tick();
    pad.epoch++;
    tick();
    pad.sample = () => 0;
    tick();
    assert.deepEqual(held, [0, 4 | 64 | 2, 0]);
  },

  async 'touch-sensitivity'({launch, touch, command, moves}) {
    await launch();
    await touch('down', 200);
    for (const [i, sensitivity] of [20, 100, 200, 300, 500].entries()) {
      await command('touch-controls', {controls: {touchSensitivity: sensitivity}});
      await touch('move', 210 + i * 10);
    }
    assert.deepEqual(moves, [10, 10, 20, 30, 30].map(x => [x, 0, 0]));
  },

  async 'touch-cancel-ownership'({launch, command, tick, runtime, held}) {
    const pressed = [];
    runtime._boot_step = bits => pressed.push(bits);
    const controls = {focusEnabled: true, bombSerial: 0, escapeSerial: 0};
    await launch();
    await command('keyboard', {code: 'KeyZ', down: true});
    await command('touch-controls', controls);
    tick();
    await command('keyboard', {code: 'ArrowLeft', down: true});
    await command('keyboard', {code: 'ArrowLeft', down: false});
    const changed = {...controls, bombSerial: 1, escapeSerial: 1};
    await command('touch-controls', changed);
    await command('touch-cancel');
    tick();
    await command('touch-controls', changed);
    tick();
    await command('touch-controls', {...changed, bombSerial: 2});
    tick();
    await command('keyboard-clear');
    tick();
    assert.deepEqual(held, [4 | 64, 4, 4 | 64, 4 | 64 | 128, 0]);
    assert.deepEqual(pressed, [4, 16, 0, 8, 0]);
  },

  async 'touch-cancel-contact'({command, touch, tick, held, moves}) {
    await command('configure', {music: 'none', options: {touchEnabled: true, touchFocusMode: 'two-finger'}});
    await command('launch');
    tick();
    await touch('down', 200);
    await command('direct-touch', {type: 'down', id: -6, x: .7, y: .5});
    tick();
    assert.equal(held.at(-1), 64);
    await command('direct-touch', {type: 'move', id: 5, x: 210 / 640, y: .5});
    await command('touch-cancel', {id: -6});
    tick();
    assert.equal(held.at(-1), 0);
    await command('touch-cancel', {id: -6});
    await command('direct-touch', {type: 'down', id: -7, x: .7, y: .5});
    await command('direct-touch', {type: 'cancel', id: -7, x: .7, y: .5});
    await touch('move', 220);
    await command('touch-cancel', {id: 5});
    await touch('move', 230);
    assert.deepEqual(moves, [[15, 0, 0], [15, 0, 0]]);
  },

  async 'touch-cancel-taps'({command, touch, tick, held}) {
    performance.now = () => 1000;
    await command('configure', {music: 'none', options: {touchEnabled: true, doubleTapBombEnabled: true}});
    await command('launch');
    tick();
    const tap = async () => {await touch('down', 200); await touch('up', 200);};
    await tap();
    await touch('down', 200);
    await command('touch-cancel');
    await tap();
    assert.equal(held.at(-1), 0);
    await tap();
    assert.equal(held.at(-1), 128);
  },

  async 'held-touch-continuity'({launch, touch, moves, stageUI, command}) {
    await launch();
    await touch('down', 200);
    await touch('move', 210);
    stageUI[0] = 1;
    await touch('move', 220);
    assert.equal(moves.length, 1);
    stageUI[0] = 0;
    await touch('move', 230);
    await command('touch-cancel');
    await touch('move', 240);
    assert.deepEqual(moves, [[15, 0, 0], [15, 0, 0]]);
  },

  async 'immediate-sfx-routing'(host) {
    await host.launch('ogg');
    await host.decoding;
    host.queueSound();
    host.tick();
    assert.equal(host.pending, 0);
    host.tick();
    assert.deepEqual(host.starts, [2]);
  },
};

if (import.meta.main) {
  if (process.argv.length === 2) {
    const {test} = await import('node:test');
    const {targets} = await import('../../tools/ports/inputs.mjs');
    const [target] = targets({game: 'th143', variant: 'normal'});
    for (const check of Object.keys(checks)) {
      test('th143 Web ' + check, () => checkTh143Host(target.directory, check));
    }
  } else {
    const check = process.argv[3];
    assert.ok(Object.hasOwn(checks, check), check);
    await checks[check](await import('./fixture.mjs'));
    process.stdout.write(check);
  }
}
