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
  target.__eaglerKeyboardMapping = {
    schema, protocol, game, epoch, origin,
    supports: () => true,
    clear: () => [],
    map: (event, down) => down && event.altKey ? null : [{...event, down}],
  };
  const dispatch = (code, down, extra = {}) => window.dispatchEvent(Object.assign(
    new Event(down ? 'keydown' : 'keyup', {cancelable: true}), {code, key: code, keyCode: 229, ...extra},
  ));
  try {
    const start = transitions().length;
    dispatch('KeyZ', true, {isComposing: true});
    dispatch('KeyZ', false);
    dispatch('ArrowUp', true, {altKey: true});
    dispatch('ArrowUp', false);
    assert.deepEqual(transitions().slice(start), [], 'composition text and shortcuts stay outside gameplay');
    dispatch('ArrowUp', true, {isComposing: true});
    dispatch('ArrowUp', false);
    assert.deepEqual(transitions().slice(start), ['down', 'up'], 'IME-marked arrow presses and releases once');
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
