import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {loadRuntime} from '../../th13/managed-runtime.mjs';
import {variants} from '../../th13/variants.mjs';

for (const {variant, entry} of variants) {
  const check = (name, body) => test(variant + ' ' + name, body);

  check('managed DATA accepts a parent-realm ArrayBuffer and rejects invalid buffers', async t => {
    const {runtimeAssets} = await import(new URL('web/sdl-runtime/runtime-assets.mjs', entry));
    const sha256 = createHash('sha256').update(Uint8Array.of(0)).digest('hex');
    const files = [...runtimeAssets, 'thbgm.fmt'].map((file, offset) =>
      ({path: 'assets/' + file, offset, bytes: 1, sha256}));
    const encoded = new TextEncoder().encode(JSON.stringify({schema: 'th13-prepared-content/1', game: 'th13', files}));
    const valid = runInNewContext('new ArrayBuffer(size)', {size: 12 + encoded.length + files.length});
    new Uint8Array(valid).set(new TextEncoder().encode('TH13PK01'));
    new DataView(valid).setUint32(8, encoded.length, true);
    new Uint8Array(valid, 12).set(encoded);
    const validate = buffer => loadRuntime(t, {variant, managedData: async request => {
      assert.deepEqual(request, {game: 'th13', epoch: 8, generation: 'installed-generation'});
      return {buffer};
    }});
    await validate(valid);
    const detached = new ArrayBuffer(32);
    structuredClone(detached, {transfer: [detached]});
    for (const invalid of [null, {}, new Uint8Array(32), new ArrayBuffer(0), detached,
      new SharedArrayBuffer(32), {byteLength: 32, [Symbol.toStringTag]: 'ArrayBuffer'}]) {
      await assert.rejects(validate(invalid), /游戏资源包无效/);
    }
  });

  check('failed startup redraw reports its cause and never starts the loop', async t => {
    for (const reason of ['WebGL context lost', '']) {
      let starts = 0;
      const {send, events} = await loadRuntime(t, {variant, core: {
        HEAPU8: new TextEncoder().encode('\0' + reason + '\0'),
        _th13_error: () => 1,
        _th13_draw_startup: () => 0,
        _th13_loop_start: () => ++starts,
      }});
      await send('configure', {music: 'none'});
      const result = await send('launch', {}, false);
      assert.equal(result.error, 'Error: ' + (reason || 'Startup animation draw failed'));
      assert.equal(starts, 0);
      assert.ok(!events.some(({event}) => event === 'runtime-info' || event === 'first-frame'));
    }
  });

  async function start(t, options = {}, extra = {}) {
    const calls = [];
    const core = Object.fromEntries(['touch_options', 'touch_controls', 'touch_cancel', 'touch'].map(key => {
      const name = '_th13_' + key;
      return [name, (...args) => calls.push([name, ...args])];
    }));
    const runtime = await loadRuntime(t, {variant, core: {...core, ...extra}});
    await runtime.send('configure', {music: 'none', options});
    await runtime.send('launch');
    const practice = {open: false};
    if (variant === 'normal') runtime.document.getElementById = id => id === 'th13-practice' && practice.open ? practice : null;
    return {...runtime, calls, practice};
  }

  check('blur clears input before SDL can report it on the next tick', async t => {
    let resets = 0;
    const {core, window} = await start(t, {}, {_th13_keys_clear: () => resets++});
    assert.equal(core.clearsInputOnBlur, true);
    resets = 0;
    window.dispatchEvent(new Event('blur'));
    assert.equal(resets, 1);
  });

  for (const first of ['swap', 'event']) {
    check(`a lost display stops presentation after the ${first} reports it first`, async t => {
      const pauses = [];
      const {core, webgl, canvas, document, events, send} = await start(t, {}, {
        HEAPU8: new TextEncoder().encode('WebGL context lost\0'),
        _th13_error: () => 0, _th13_keys_clear() {}, _th13_loop_pause: value => pauses.push(value),
      });
      const errors = () => events.filter(e => e.event === 'error').map(e => e.error);
      const loss = new Event('webglcontextlost', {cancelable: true});
      webgl.isContextLost = () => true;
      if (first === 'swap') core.onGameFrame(false, 1, 1);
      canvas.dispatchEvent(loss);
      if (first === 'event') core.onGameFrame(false, 1, 1);
      assert.ok(loss.defaultPrevented);
      assert.equal(errors().length, 1);
      assert.match(errors()[0], /图形环境失效/);

      webgl.isContextLost = () => false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      document.dispatchEvent(new Event('visibilitychange'));
      core.onGameFrame(true, 1, 1);
      assert.equal(pauses.at(-1), 1);
      assert.ok(!events.some(e => e.event === 'first-frame'));
      const retry = await send('launch', {}, false);
      assert.equal(retry.error, 'Error: ' + errors()[0]);
      assert.equal(errors().length, 1);
      core.HEAPU8 = new TextEncoder().encode('other failure\0');
      core.onGameFrame(false, 1, 1);
      assert.equal(errors()[1], 'other failure');
    });
  }

  check('managed touch settings reach native endpoints with clamped sensitivity', async t => {
    const options = {touchEnabled: true, touchMovementMode: 'touch-unlimited',
      touchSensitivity: 900, touchFocusMode: 'two-finger', doubleTapBombEnabled: true};
    const {send, calls} = await start(t, options);
    assert.deepEqual(calls.at(-1), ['_th13_touch_options', 1, 1, 3, 1, 1]);
    calls.length = 0;
    await send('touch-controls', {touchSensitivity: 200, fireEnabled: true, focusEnabled: true,
      bombSerial: 12, escapeSerial: 8, joystickX: 32767, joystickY: -100});
    assert.deepEqual(calls.at(-1), ['_th13_touch_controls', 1, 1, 1, 12, 8, 32767, -100]);
    assert.deepEqual(calls.find(row => row[0] === '_th13_touch_options'), ['_th13_touch_options', 1, 1, 2, 1, 1]);
    calls.length = 0;
    await send('touch-controls', {touchSensitivity: 99});
    assert.equal(options.touchSensitivity, 200);
    assert.equal(calls.some(row => row[0] === '_th13_touch_options'), false);
  });

  check('managed direct touch normalizes coordinates and fails closed outside live input', async t => {
    const options = {touchEnabled: true};
    const {send, calls, document, practice} = await start(t, options);
    calls.length = 0;
    const down = {type: 'down', id: 7, x: .42, y: .35};
    await send('direct-touch', down);
    assert.deepEqual(calls, [['_th13_touch', 0, 7, .5, .5]]);
    calls.length = 0;
    await send('touch-cancel', {id: -1000001});
    await send('direct-touch', {type: 'cancel', id: 7});
    assert.deepEqual(calls, [['_th13_touch', 3, -1000001, 0, 0], ['_th13_touch', 3, 7, 0, 0]]);
    calls.length = 0;
    await send('touch-cancel', {id: 2 ** 32 + 7});
    await send('direct-touch', {...down, x: NaN});
    document.hidden = true;
    await send('direct-touch', down);
    document.hidden = false;
    if (variant === 'normal') {
      practice.open = true;
      await send('direct-touch', down);
      practice.open = false;
    }
    options.touchEnabled = false;
    await send('direct-touch', down);
    assert.deepEqual(calls, []);
    await send('touch-cancel');
    assert.deepEqual(calls, [['_th13_touch_cancel']]);
  });

  check('managed pointer cancellation releases only the cancelled finger', async t => {
    const {calls, canvas, practice} = await start(t, {touchEnabled: true});
    calls.length = 0;
    const pointer = (type, pointerId) => canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerType: 'touch', pointerId, clientX: 420, clientY: 280,
    }));
    pointer('pointerdown', 21);
    pointer('pointerdown', 22);
    pointer('pointercancel', 22);
    pointer('lostpointercapture', 22);
    pointer('pointerup', 22);
    pointer('pointermove', 21);
    pointer('lostpointercapture', 21);
    if (variant === 'normal') { practice.open = true; pointer('pointerdown', 23); pointer('pointercancel', 23); }
    assert.deepEqual(calls, [
      ['_th13_touch', 0, 21, .5, .5], ['_th13_touch', 0, 22, .5, .5], ['_th13_touch', 3, 22, 0, 0],
      ['_th13_touch', 1, 21, .5, .5], ['_th13_touch', 3, 21, 0, 0],
    ]);
  });

  check('managed frame callback reports the actual SDL audio queue', async t => {
    const {core, events} = await start(t, {}, {th13Audio: {device: true, failed: false,
      mixedFrames: 44100, queuedFrames: 4410, sampleRate: 44100, track: 2, musicCursor: 100, suspended: false}});
    core.onGameFrame(true, 4, 1);
    const audio = events.find(({event}) => event === 'audio-health');
    assert.equal(audio.ready, true);
    assert.equal(audio.renderedFrames, 44100);
    assert.equal(audio.queuedFrames, 4410);
    assert.equal(audio.queuedMs, 100);
    assert.equal(audio.track, 2);
    assert.equal(audio.errorCode, 0);
  });
}
