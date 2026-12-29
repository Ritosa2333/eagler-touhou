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
  const page = await browser.newPage();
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
  assert.deepEqual(errors, []);
  console.log('TH20', program.wasmSha256, 'touch, stall and resume passed at 60, 120, 144 and 240 Hz');
} finally {
  await browser?.close();
  await server.close();
}
