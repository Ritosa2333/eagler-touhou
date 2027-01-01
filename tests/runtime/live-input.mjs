import assert from 'node:assert/strict';
import {dirname, resolve} from 'node:path';
import {existsSync, readFileSync} from 'node:fs';
import {sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import test from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {root, targets} from '../../tools/ports/inputs.mjs';

export {settle};

export function shellPaths(game) {
  const [target] = targets({game, variant: 'multiplayer'});
  const runtime = resolve(root, target.directory, 'web/sdl-runtime');
  const commonRoot = process.env.EAGLER_COMMON_ROOT ?? resolve(root, 'common');
  const sourcePath = process.env[game.toUpperCase() + '_SHELL_UNDER_TEST'] || resolve(runtime, 'shell.mjs');
  const record = resolve(dirname(sourcePath), 'runtime-files.json');
  const inventory = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')).files : null;
  const program = sdlProgramFiles(game, inventory && (name => Object.hasOwn(inventory, name)));
  return {runtime, commonRoot, sourcePath, program};
}

// Run the generated keyboard adapter and the actual shell listeners. The
// Launcher stub maps directions and declines shortcuts. A mapped rejection
// must not leave a raw DOWN behind when its UP goes back to the mapper.
export function checkKeyboardOwnership(target, window, transitions) {
  const {schema, protocol, game, epoch, origin} = target.__eaglerKeyboardInputBridge;
  const dispatch = (code, down, extra = {}) => window.dispatchEvent(Object.assign(
    new Event(down ? 'keydown' : 'keyup', {cancelable: true}), {code, key: code, keyCode: 229, ...extra},
  ));
  const releaseUnderModifier = () => {
    for (const modifier of ['altKey', 'metaKey']) {
      const before = transitions().length;
      dispatch('KeyZ', true);
      dispatch('KeyZ', false, {[modifier]: true});
      assert.deepEqual(transitions().slice(before), ['down', 'up'], 'release a held shot under ' + modifier);
    }
  };
  if (game === 'th17' || game === 'th20') {
    releaseUnderModifier();
    const start = transitions().length;
    dispatch('KeyZ', true, {isComposing: true});
    dispatch('KeyZ', false);
    assert.deepEqual(transitions().slice(start), [], 'composition text stays out without a mapper');
    dispatch('KeyZ', true, {altKey: true});
    dispatch('KeyZ', false);
    assert.deepEqual(transitions().slice(start), game === 'th20' ? ['down', 'up'] : [],
      'only TH20 forwards native Alt combinations without a mapper');
  }
  target.__eaglerKeyboardMapping = {
    schema, protocol, game, epoch, origin,
    supports: () => true,
    clear: () => [],
    map: (event, down) => down && event.altKey ? null : [{...event, down}],
  };
  try {
    const start = transitions().length;
    dispatch('KeyZ', true, {launcherOwnsFocus: true});
    dispatch('KeyZ', false);
    dispatch('KeyZ', true, {isComposing: true});
    dispatch('KeyZ', false);
    dispatch('ArrowUp', true, {altKey: true});
    dispatch('ArrowUp', false);
    assert.deepEqual(transitions().slice(start), [], 'composition text and shortcuts stay outside gameplay');
    dispatch('ArrowUp', true, {isComposing: true});
    dispatch('ArrowUp', false);
    assert.deepEqual(transitions().slice(start), ['down', 'up'], 'IME-marked arrow presses and releases once');
    releaseUnderModifier();
  } finally {
    delete target.__eaglerKeyboardMapping;
  }
}

export function gate() {
  const {promise, resolve: release} = Promise.withResolvers();
  return {promise, release};
}

export function events(extra = {}) {
  const listeners = new Map();
  return {
    ...extra,
    addEventListener(name, callback) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(callback);
    },
    dispatchEvent(event) {
      for (const callback of listeners.get(event.type) || []) callback(event);
      return true;
    },
  };
}

export const direct = {command: 'direct-touch', type: 'down', id: 9, x: .5, y: .5};
export const controls = (bombSerial = 0, extra = {}) => ({
  command: 'touch-controls', controls: {
    fireEnabled: true, focusEnabled: true, joystickX: 16384, joystickY: -16384, bombSerial, escapeSerial: 0, ...extra,
  },
});
export const count = (h, name) => h.calls.filter(call => call[0] === name).length;

export function inputDuringWait(harness, until, resourceModes) {
  test('input and replies bypass a blocked save without restarting the game', async () => {
    const h = await harness();
    await h.start();
    const release = h.blockSync();
    try {
      const before = count(h, 'sync');
      const pending = h.send({command: 'sync'});
      await until(() => count(h, 'sync') > before, 'blocked sync');
      const {starts} = h.native;
      const key = h.send({command: 'keyboard', code: 'KeyZ', down: true});
      const down = h.send(direct);
      const held = h.send(controls(1));
      await settle();
      for (const id of [key, down, held]) assert(h.ack(id)?.ok, 'input waited for storage');
      assert.equal(count(h, 'touch'), 1);
      assert.equal(h.native.bombPulses, 1);
      assert.equal(h.ack(pending), undefined);
      if ('updates' in h.native) {
        assert.equal(h.native.starts, starts);
        assert.equal(h.native.updates, 0);
      }
      const cancel = h.send({command: 'touch-cancel'});
      await settle();
      assert(h.ack(cancel)?.ok);
      assert.equal(h.native.fire, true);
      assert.equal(h.native.focus, false);
      assert.equal(h.native.x, 0);
      assert.equal(h.native.bombPulses, 1);
    } finally {
      release();
      await settle();
    }
  });

  test('live touch and cancellation bypass a blocked resource transfer', async () => {
    for (const multiplayer of resourceModes) {
      const h = await harness({multiplayer});
      await h.start();
      const release = h.blockResource();
      try {
        const pending = h.send({command: 'resources', resources: [{path: '/fonts/probe.bin', url: './held-font.bin', bytes: 4}]});
        await until(() => count(h, 'resource') === 1, 'blocked resource');
        await h.request(direct);
        await h.request(controls(1));
        await h.request({command: 'touch-cancel'});
        assert.equal(count(h, 'touch'), 1);
        assert.equal(h.native.bombPulses, 1);
        assert.equal(h.ack(pending), undefined);
      } finally {
        release();
        await settle();
      }
    }
  });
}

// A restored canvas has no resources from the previous SDL context. Exercise
// the actual runtime inbox before the queued loss event and again after it.
export function lostDisplay(game, create, until) {
  for (const ordinary of [true, false]) {
    const mode = ordinary ? 'ordinary' : 'room';
    test(mode + ' stops after a lost swap and cannot resume stale graphics', async () => {
      const h = await create(ordinary);
      let lost = false;
      const gl = {isContextLost: () => lost};
      h.canvas.getContext = () => {
        assert.ok(h.native.opens, 'SDL must create the context first');
        return gl;
      };
      await h.start();
      assert.ok(h.Module.runtimePrepare());
      const stats = new Uint32Array(h.core.memory.buffer, h.core.sdl_stats(), 6);
      stats[5] = 1; // An older module can still report success on loss.
      lost = true;
      h.Module.runtimeFinish(0, 0);
      assert.ok(!h.notifications.some(e => e.event === 'first-frame'));
      const loss = {type: 'webglcontextlost', preventDefault() {}};
      h.canvas.dispatchEvent(loss);
      h.canvas.dispatchEvent(loss);
      assert.equal(h.notifications.filter(e => e.event === 'error').length, 1);
      assert.ok(count(h, 'stop') > 0);
      lost = false;
      h.canvas.dispatchEvent({type: 'webglcontextrestored'});
      h.calls.length = 0;
      h.document.dispatchEvent({type: 'visibilitychange'});
      h.window.dispatchEvent({type: 'pageshow'});
      await settle();
      assert.equal(h.Module.runtimePrepare(), false);
      assert.ok(!h.calls.some(([key, value]) => key === 'pause' && value === 0));
      await h.request({command: 'sync'});
      const retry = h.send({command: 'launch'});
      await until(() => h.ack(retry), 'old canvas launch rejection');
      assert.match(h.ack(retry).error, /图形环境/);
      assert.equal(count(h, 'start'), 0);
      await h.window['__' + game + 'Runtime'].stop();
      const fresh = await create(ordinary);
      await fresh.start();
      assert.equal(count(fresh, 'start'), 1);
    });
  }
  test('room preview rejects a lost title without waiting for its deadline', async () => {
    const h = await create(false);
    await h.ready();
    await h.request({command: 'configure', language: 'lang_ja', music: 'none', options: {}});
    let probes = 0;
    h.core.sdl_room_preview_ready = () => {
      if (++probes === 1) {
        h.canvas.dispatchEvent({type: 'webglcontextlost', preventDefault() {}});
        return 0;
      }
      return 1;
    };
    const pending = h.send({command: 'prepare-room'});
    await until(() => h.ack(pending), 'rejected preview');
    assert.match(h.ack(pending).error, /图形环境/);
    assert.ok(!h.ack(pending).presented);
  });
}

export function roomFirstFrame(harness, options) {
  test('retaining the title canvas needs a new swap for each room launch', async () => {
    const h = await harness();
    await h.ready();
    await h.request({command: 'configure', music: 'none', options: {}});
    await h.request({command: 'prepare-room'});
    const stats = new Uint32Array(h.core.memory.buffer, h.core.sdl_stats(), 6);
    const launches = () => h.notifications.filter(e => e.event === 'first-frame').map(e => e.launchSerial);
    const expected = [];
    for (const launchSerial of [17, 18]) {
      stats[5] += 2;
      h.Module.runtimeFinish(0, 0); // The retained room is showing its title.
      await h.request({command: 'configure', music: 'none', options});
      await h.request({command: 'launch', launchSerial});
      h.Module.runtimeFinish(0, 0); // A callback with no new image yet.
      assert.deepEqual(launches(), expected, 'a preview is not a submitted frame of this run');
      ++stats[5];
      h.Module.runtimeFinish(0, 0);
      h.Module.runtimeFinish(0, 0);
      expected.push(launchSerial);
      assert.deepEqual(launches(), expected);
      await h.request({command: 'return-room'});
    }
  });
}
