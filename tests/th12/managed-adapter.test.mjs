import assert from 'node:assert/strict';
import {setImmediate as settle} from 'node:timers/promises';
import {checkouts} from './checkouts.mjs';

for (const {entry, check, variant} of checkouts) {
  const multiplayer = variant === 'multiplayer';
  const {installManagedShell, managedCommandHandler, runtimeOptions} = await import(new URL('src/managed-shell.mjs', entry));
  const {ManagedInput} = await import(new URL('src/managed-input.mjs', entry));

  check('touch cancellation preserves signed host ids and rejects invalid ids before reaching WASM', async () => {
    const calls = [];
    const handle = managedCommandHandler({
      pointer: message => calls.push(['down', message.id]),
      cancelTouch: id => calls.push(['cancel', id]),
    });
    const down = {command: 'direct-touch', type: 'down', x: .5, y: .5};
    for (const id of [null, false, '0', NaN, 1.5, 2147483648, -2147483649]) {
      await assert.rejects(handle({...down, id}));
      await assert.rejects(handle({command: 'touch-cancel', id}));
    }
    assert.deepEqual(calls, []);
    for (const id of [0, -1000000, -2147483648, 2147483647]) {
      await handle({...down, id});
      await handle({command: 'touch-cancel', id});
      assert.deepEqual(calls.splice(0), [['down', id], ['cancel', id]]);
    }
    await handle({command: 'touch-cancel'});
    assert.deepEqual(calls, [['cancel', undefined]]);
  });

  check('managed protocol: authenticates navigation and serializes resources before launch', async () => {
    const messages = [], calls = [];
    const pending = Promise.withResolvers();
    const environment = Object.assign(new EventTarget(), {
      location: new URL('https://example.test/th12?runtimeEpoch=7'),
      parent: {postMessage: message => messages.push(message)},
    });
    const emit = installManagedShell({
      running: () => false,
      async resources(items) {
        calls.push('resources');
        if (items[0]?.wait) await pending.promise;
      },
      configure: () => calls.push('configure'),
      launch: () => calls.push('launch'),
      key: (code, down) => calls.push([code, down]),
    }, environment, {announceReady: false});
    function send(command, fields = {}, envelope = {}) {
      const data = {protocol: 'eagler-touhou/1', game: 'th12', epoch: 7, request: command, command, ...fields};
      environment.dispatchEvent(Object.assign(new Event('message'), {
        source: environment.parent, origin: environment.location.origin, data, ...envelope,
      }));
    }
    send('launch');
    await settle();
    assert.equal(messages.at(-1).ok, false);
    emit.ready();
    assert.equal(messages.at(-1).event, 'ready');
    if (multiplayer) {
      assert.equal(messages.at(-1).roomPreview, true);
      assert.equal(messages.at(-1).roomReturn, true);
    }
    send('launch');
    await settle();
    assert.equal(messages.at(-1).ok, false);
    const key = {code: 'KeyZ', down: true};
    const before = messages.length;
    send('keyboard', {...key, epoch: 6});
    send('keyboard', key, {origin: 'https://other.test'});
    send('keyboard', key, {source: {}});
    await settle();
    assert.deepEqual(calls, []);
    assert.equal(messages.length, before);
    send('keyboard', key);
    await settle();
    assert.deepEqual(calls.splice(0), [['KeyZ', true]]);
    send('resources', {resources: [{wait: true}]});
    send('configure', {music: 'none', language: 'ja', options: {}});
    send('launch');
    await settle();
    assert.deepEqual(calls, ['resources']);
    pending.resolve();
    await settle();
    assert.deepEqual(calls, ['resources', 'resources', 'configure', 'launch']);
    assert.equal(messages.at(-1).ok, true);
    assert.equal(messages.at(-1).epoch, 7);
  });

  if (multiplayer) check('managed protocol: multiplayer render scale must match an SDL option', () => {
    for (const renderScale of [1, 2]) assert.equal(runtimeOptions({renderScale}).renderScale, renderScale);
    for (const renderScale of [0, 1.5, 3, '1', true, null]) assert.throws(() => runtimeOptions({renderScale}));
  });

  check('managed protocol: reconfiguration preserves an omitted display limit', async () => {
    const settings = [];
    const handle = managedCommandHandler({running: () => false, resources() {}, configure: value => settings.push(value)});
    const configure = options => handle({command: 'configure', music: 'none', language: 'ja', options});
    for (const limitPresentationTo60 of [false, true]) {
      await configure({limitPresentationTo60});
      await configure({});
      assert.equal(settings.at(-1).options.limitPresentationTo60, limitPresentationTo60);
    }
  });

  check('managed touch: configuration and live controls share the sensitivity bounds', async () => {
    const received = [];
    const handle = managedCommandHandler({touch: message => received.push(message.touchSensitivity)});
    const touch = touchSensitivity => handle({command: 'touch-controls', touchSensitivity,
      fireEnabled: false, focusEnabled: false, joystickX: 0, joystickY: 0, bombSerial: 0, escapeSerial: 0});
    for (const touchSensitivity of [100, 180, 300]) {
      assert.equal(runtimeOptions({touchSensitivity}).touchSensitivity, touchSensitivity);
      await touch(touchSensitivity);
    }
    for (const touchSensitivity of [99, 301, NaN, Infinity, '100']) {
      assert.throws(() => runtimeOptions({touchSensitivity}));
      await assert.rejects(touch(touchSensitivity));
    }
    assert.deepEqual(received, [100, 180, 300]);
  });

  check('managed gamepad: maps every semantic action and rejects retired owners', () => {
    let actions = 0, samples = 0;
    const environment = {location: new URL('https://example.test/th12?runtimeEpoch=7')};
    const owner = environment.__eaglerGamepadMapping = {
      schema: 'eagler-touhou/gamepad-input/1', protocol: 'eagler-touhou/1',
      game: 'th12', epoch: 7, origin: environment.location.origin,
      enabled: () => true, sample: () => { samples++; return actions; },
    };
    const input = new ManagedInput(environment);
    const bits = [1, 2, 8, 256, 16, 32, 64, 128, 512, 0x80000, 4, 0x200000];
    for (const [index, expected] of bits.entries()) {
      actions = 1 << index;
      assert.equal(input.pad(), expected);
    }
    assert.equal(samples, 12);
    actions = 4096;
    assert.equal(input.pad(), 0);
    owner.epoch = 6;
    assert.equal(input.pad(), null);
    assert.equal(samples, 13);
  });

  check('managed gamepad: mapping ownership and keyboard delivery stay separate', () => {
    const environment = {location: new URL('https://example.test/th12?runtimeEpoch=7')};
    const input = new ManagedInput(environment);
    const {__eaglerKeyboardInputBridge: keyboard, __eaglerGamepadInputBridge: pad} = environment;
    assert.equal(keyboard.schema, 'eagler-touhou/keyboard-input/1');
    assert.equal(keyboard.epoch, 7);
    assert.equal(keyboard.origin, environment.location.origin);
    assert.equal(keyboard.submit({command: 'keyboard'}), false);
    assert.equal(Object.isFrozen(keyboard), true);
    assert.equal(pad.owned(), false);
    assert.equal(pad.sample(0), -1);
    environment.__eaglerGamepadMapping = {schema: pad.schema, protocol: pad.protocol,
      game: pad.game, epoch: 7, origin: pad.origin, enabled: () => true, sample: () => 128};
    assert.equal(pad.owned(), true);
    assert.equal(pad.sample(0), 128);
    assert.equal(input.pad(), 128);
    environment.__eaglerGamepadMapping.epoch = 8;
    assert.equal(pad.owned(), false);
    assert.equal(pad.sample(0), -1);
    const preview = {location: new URL('https://example.test/preview')};
    new ManagedInput(preview);
    assert.equal(preview.__eaglerKeyboardInputBridge, undefined);
  });

  if (!multiplayer) continue;
  check('managed protocol: WebSocket fallback requires explicit boolean opt-in', () => {
    assert.equal(runtimeOptions({netplayAllowWebsocketFallback: true}).netplayAllowWebsocketFallback, true);
    assert.equal(runtimeOptions({}).netplayAllowWebsocketFallback, undefined);
    assert.throws(() => runtimeOptions({netplayAllowWebsocketFallback: 'true'}));
  });
}
