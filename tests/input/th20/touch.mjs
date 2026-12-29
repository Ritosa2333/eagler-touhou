// Replace the display timestamps only. Exercise the real Emscripten callback,
// gesture sampler, menu input history and renderer in a verified TH20 package.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchBrowser } from '../../../tools/browser/launch.mjs';
import { serveSdlRelease } from '../../runtime/sdl-browser.mjs';

const [root, data] = process.argv.slice(2);
assert(root && data, 'Usage: node tests/input/th20/touch.mjs RUNTIME_RELEASE TH20_DATA');
const fonts = resolve(import.meta.dirname, '../../../common/fonts');
const server = await serveSdlRelease({ game: 'th20', root, data, fonts });
let browser;
try {
  browser = await launchBrowser({ args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const { frame, program } = await server.open(page, 'normal');
  await page.evaluate(async () => {
    await rpc('configure', { music: 'none', options: { touchEnabled: true } });
    await rpc('launch');
  });
  await page.waitForFunction(() => events.some(e => e.event === 'first-frame'), null, { timeout: 90000 });
  await frame.waitForFunction(() => __th20Runtime.status()[3] === 1);
  const samples = await frame.evaluate(async () => {
    const runtime = __th20Runtime;
    const { core } = runtime;
    const presented = () => new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5];
    const raf = window.requestAnimationFrame;
    let next;
    window.requestAnimationFrame = callback => { next = callback; return 1; };
    try {
      for (let i = 0; i < 200 && !next; ++i) await new Promise(resolve => setTimeout(resolve, 25));
      let time = performance.now();
      const pulse = delta => {
        const before = presented();
        const callback = next;
        next = null;
        callback(time += delta);
        return [presented() - before, runtime.status()[9]];
      };
      // A cancelled direct touch and a late release must not confirm.
      const finger = { command: 'direct-touch', id: 7, x: .5, y: .5 };
      await runtime.command({ ...finger, type: 'down' });
      await runtime.command({ command: 'touch-cancel' });
      await runtime.command({ ...finger, type: 'up' });
      const cancelled = pulse(100);
      const timing = [240, 144, 120, 60].map(hz => {
        core.sdl_loop_pause(1);
        const hidden = pulse(2000);
        core.sdl_loop_pause(0);
        const resume = pulse(1000);
        const stall = pulse(100);
        const sameTime = pulse(0);
        core.sdl_touch(0, 7, .5, .5);
        core.sdl_touch(2, 7, .5, .5);
        const tap = Array.from({ length: Math.ceil(hz / 60) }, () => pulse(1000 / hz));
        core.sdl_touch_cancel();
        pulse(1000 / 60);
        return { hz, hidden, resume, stall, sameTime, tap };
      });
      return { cancelled, timing };
    } finally {
      window.requestAnimationFrame = raf;
      if (next) raf.call(window, next);
    }
  });
  assert.deepEqual(samples.cancelled, [1, 0]);
  for (const { hz, hidden, resume, stall, sameTime, tap } of samples.timing) {
    assert.deepEqual([hidden[0], resume[0], stall[0], sameTime[0]], [0, 0, 1, 0]);
    for (const idle of tap.slice(0, -1)) assert.deepEqual(idle, [0, 0]);
    assert.deepEqual(tap.at(-1), [1, 0x80001], hz + ' Hz tap should confirm on the next update');
  }
  await frame.evaluate(() => __th20Runtime.stop());
  await page.waitForFunction(() => events.some(e => e.event === 'exit' && e.code === 0));
  assert.deepEqual(await page.evaluate(() => events.filter(e => e.event === 'error')), []);
  await page.close();

  // Start another session in the same profile with the real 176-byte save.
  // Swap Shoot/Bomb and Left/Right in the first keyboard binding table.
  const reopened = await context.newPage();
  reopened.on('pageerror', error => errors.push(error.message));
  const { frame: stage } = await server.open(reopened, 'normal');
  const keys = await reopened.evaluate(async () => {
    const { bytes } = await rpc('read', { path: 'th20.cfg' });
    if (bytes.length !== 176) throw Error('Invalid saved configuration');
    const offsets = [40, 42, 52, 54];
    const original = offsets.map(i => bytes[i]);
    [bytes[40], bytes[42], bytes[52], bytes[54]] = [bytes[42], bytes[40], bytes[54], bytes[52]];
    await rpc('write', { path: 'th20.cfg', bytes });
    await rpc('configure', { music: 'none', options: { touchEnabled: true, touchMovementMode: 'joystick' } });
    await rpc('launch');
    return original;
  });
  assert.deepEqual(keys, [90, 88, 37, 39]);
  await reopened.waitForFunction(() => events.some(e => e.event === 'first-frame'), null, { timeout: 90000 });
  const mapped = await stage.evaluate(async () => {
    const runtime = __th20Runtime;
    const { core } = runtime;
    const count = () => new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5];
    const deadline = performance.now() + 120000;
    const wait = async frames => {
      const target = count() + frames;
      while (count() < target) {
        if (performance.now() > deadline) throw Error('TH20 stopped at ' + runtime.status());
        await new Promise(requestAnimationFrame);
      }
      return runtime.status()[9];
    };
    const touch = async controls => {
      await runtime.command({ command: 'touch-controls', ...controls });
      return wait(3);
    };
    const key = async down => {
      await runtime.command({ command: 'keyboard', code: 'KeyX', key: 'x', keyCode: 88, down });
      return wait(3);
    };

    await wait(12);
    core.sdl_touch(0, 7, .5, .5);
    core.sdl_touch(2, 7, .5, .5);
    const menu = await wait(1);
    await wait(5);
    for (let i = 0; i < 25 && runtime.status()[0] !== 7; ++i) {
      await key(true);
      await key(false);
      await wait(18);
    }
    if (runtime.status()[0] !== 7) throw Error('Stage did not start');
    await wait(110);
    return {
      menu,
      shoot: await touch({ fireEnabled: true }),
      neutral: await touch({}),
      right: await touch({ joystickX: 32767 }),
      left: await touch({ joystickX: -32767 }),
      centered: await touch({}),
      keyboard: await key(true),
      combined: await touch({ fireEnabled: true }),
      touchOnly: await key(false),
      combinedAgain: await key(true),
      keyboardOnly: await touch({}),
      released: await key(false),
    };
  });
  assert.deepEqual(mapped, {
    menu: 0x80001, shoot: 1, neutral: 0, right: 0x80, left: 0x40, centered: 0, keyboard: 1,
    combined: 1, touchOnly: 1, combinedAgain: 1, keyboardOnly: 1, released: 0,
  });
  await stage.evaluate(() => __th20Runtime.stop());
  await reopened.waitForFunction(() => events.some(e => e.event === 'exit' && e.code === 0));
  assert.deepEqual(await reopened.evaluate(() => events.filter(e => e.event === 'error')), []);
  assert.deepEqual(await reopened.evaluate(async () => {
    const { bytes } = await rpc('read', { path: 'th20.cfg' });
    return [40, 42, 52, 54].map(i => bytes[i]);
  }), [88, 90, 39, 37]);
  assert.deepEqual(errors, []);
  console.log('TH20', program.wasmSha256, 'touch at 60–240 Hz, resume and rebound actions passed');
} finally {
  await browser?.close();
  await server.close();
}
