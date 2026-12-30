// Run against a verified release and a local game archive. Exercise virtual
// pads and a temporary launcher mapping through SDL and the real game polls.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchBrowser } from '../../../tools/browser/launch.mjs';
import { serveSdlRelease } from '../../runtime/sdl-browser.mjs';

const [root, data] = process.argv.slice(2);
assert(root && data, 'Usage: node tests/input/th20/gamepad.mjs RUNTIME_RELEASE TH20_DATA');
const fonts = resolve(import.meta.dirname, '../../../common/fonts');
const server = await serveSdlRelease({ game: 'th20', root, data, fonts });
let browser;
try {
  browser = await launchBrowser({ args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const pads = [0, 1].map(index => ({
      index, id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', mapping: 'standard',
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      axes: [0, 0, 0, 0], timestamp: 1, connected: index === 0,
    }));
    Object.defineProperty(navigator, 'getGamepads', { value: () => pads.map(pad => pad.connected ? pad : null) });
    window.changePad = ({ index = 0, x = 0, y = 0, buttons = [], connected = true }) => {
      const pad = pads[index];
      pad.axes = [x, y, 0, 0];
      pad.buttons = pad.buttons.map((_, index) => ({
        pressed: buttons.includes(index), value: Number(buttons.includes(index)),
      }));
      pad.timestamp++;
      if (connected !== pad.connected) {
        pad.connected = connected;
        const type = connected ? 'gamepadconnected' : 'gamepaddisconnected';
        window.dispatchEvent(Object.assign(new Event(type), { gamepad: pad }));
      }
    };
  });
  const { frame, program } = await server.open(page, 'normal');
  await page.evaluate(() => rpc('launch'));
  await page.waitForFunction(() => events.some(e => e.event === 'first-frame'), null, { timeout: 90000 });
  const sample = async (state, expected) => {
    const target = await frame.evaluate(state => {
      changePad(state);
      const { core } = __th20Runtime;
      return new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5] + 4;
    }, state);
    await frame.waitForFunction(target => {
      const { core } = __th20Runtime;
      return new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5] >= target;
    }, target);
    const current = await frame.evaluate(() => __th20Runtime.status()[9]);
    assert.equal(current, expected, JSON.stringify(state) + ': raw ' + current + ', expected ' + expected);
  };
  await sample({}, 0);
  await sample({ x: 0.55, y: -0.55 }, 0);
  await sample({ x: -1, y: 1 }, 0x60);
  await sample({ x: 1, y: -1 }, 0x90);
  await sample({ buttons: [12, 14] }, 0x50);
  await sample({ buttons: [13, 15] }, 0xa0);
  const key = down => page.evaluate(down => rpc('keyboard', { code: 'KeyZ', key: 'z', keyCode: 90, down }), down);
  await key(true);
  await sample({ buttons: [0], x: -1 }, 0x41);
  await sample({ connected: false }, 1);
  await key(false);
  await sample({ connected: false }, 0);
  await sample({}, 0);
  await sample({ buttons: [0] }, 1);
  await sample({}, 0);
  await sample({ index: 1 }, 0);
  await sample({ index: 1, buttons: [2] }, 8);
  await sample({ x: 1 }, 0x88);
  await sample({ index: 1, connected: false }, 0x80);
  await page.locator('#launcher-editor').focus();
  await sample({ x: 1 }, 0);
  await frame.locator('canvas').focus();
  await sample({ x: 1 }, 0);
  await sample({}, 0);
  await sample({ x: 1 }, 0x80);
  // The launcher takes ownership while the stick is still held. Its Focus
  // action is the only input until ownership returns and the stick centers.
  await frame.evaluate(() => {
    window.__eaglerGamepadMapping = {
      ...window.__eaglerGamepadInputBridge,
      enabled: () => true, sample: () => 4, clear() {},
    };
  });
  await sample({ x: 1 }, 8);
  await frame.evaluate(() => { delete window.__eaglerGamepadMapping; });
  await sample({ x: 1 }, 0);
  await sample({}, 0);
  await sample({ x: -1 }, 0x40);
  await frame.evaluate(() => __th20Runtime.stop());
  await page.waitForFunction(() => events.some(e => e.event === 'exit' && e.code === 0));
  assert.deepEqual(await page.evaluate(() => events.filter(e => e.event === 'error')), []);
  assert.deepEqual(errors, []);
  console.log('TH20', program.wasmSha256, 'gamepad axes, D-pad, held keyboard and disconnect passed');
} finally {
  await browser?.close();
  await server.close();
}
