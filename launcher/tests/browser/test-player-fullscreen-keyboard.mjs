import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {authoredSourcesPlugin} from '../../lib/authored-source-resolution.mjs';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const fixture = `
import {bindPlayerInput} from './app/services/player-input.ts';
import {createTouchNativePorts} from './app/services/touch-native.ts';

const player = document.getElementById('player');
const frame = document.getElementById('gameFrame');
const toggle = document.getElementById('fullscreenToggle');
const noop = () => {};
const subscribe = () => noop;
const translate = key => key;
const nativeTouch = createTouchNativePorts({document, screen, mobile: false, translate});
const session = {
  nativeTouch,
  getSnapshot: () => ({playerOpen: true}),
  getActiveSettings: () => null,
  touchLayout: {getSnapshot: () => ({isEditing: false}), subscribe},
  touchFireState: {getEnabled: () => false},
  gamepad: {suspend: noop},
  room: {},
  togglePlayerFullscreen: () => nativeTouch.isFullscreen()
    ? nativeTouch.exitPlayerFullscreen() : nativeTouch.enterFullscreen(player),
};
toggle.onclick = session.togglePlayerFullscreen;
frame.addEventListener('load', () => {
  const target = frame.contentWindow;
  const snapshot = {epoch: 1, launched: true, ready: true, firstFrame: true};
  const context = {...snapshot, target, game: 'th05', targetOrigin: location.origin};
  const native = {...context, document: frame.contentDocument};
  session.getRuntime = () => ({
    getSnapshot: () => snapshot, getInputContext: () => context,
    getMidiEventContext: () => native, postInput: noop, subscribe, subscribeEvents: subscribe,
  });
  window.keys = [];
  for (const type of ['keydown', 'keyup']) {
    target.addEventListener(type, event => window.keys.push([event.code, type]));
  }
  bindPlayerInput({session, document, window, translate});
  frame.focus();
}, {once: true});
frame.src = '/runtime';
`;
const {outputFiles: [script]} = await build({
  absWorkingDir: project, stdin: {contents: fixture, resolveDir: project},
  bundle: true, format: 'esm', write: false, plugins: [authoredSourcesPlugin(project)],
});
const markup = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<section id="player"><button id="fullscreenToggle">Fullscreen</button><input id="settings">
<div id="gameViewport"><iframe id="gameFrame" allowfullscreen></iframe></div>
<div id="touchDirectSurface"></div><div id="touchLayoutSafeZone"></div>
<button id="gameZoomToggle" hidden><strong></strong><small id="gameZoomScale"></small></button>
<div hidden><button id="touchFire"></button><button id="touchFocus"></button>
<button id="touchFunction"></button><button id="touchEscape"></button><button id="touchBomb"></button>
<button id="touchRestart"></button><div id="touchJoystick"><div id="touchJoystickKnob"></div></div>
<button id="touchThpracBackspace"></button><button id="touchThpracTab"></button><button id="touchThpracMenu"></button></div></section>
<script type="module" src="/fixture.js"></script>`;
const server = createServer((request, response) => {
  if (request.url === '/fixture.js') response.writeHead(200, {'content-type': 'text/javascript'}).end(script.contents);
  else response.writeHead(200, {'content-type': 'text/html'}).end(request.url === '/runtime' ? '<canvas></canvas>' : markup);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
async function verifyGameplayInput(page) {
  assert.equal(await page.evaluate(() => document.activeElement.id), 'gameFrame');
  await page.evaluate(() => keys.length = 0);
  for (const key of ['ArrowUp', 'z', 'Enter']) await page.keyboard.press(key);
  assert.deepEqual(await page.evaluate(() => keys), ['ArrowUp', 'KeyZ', 'Enter'].flatMap(code => [
    [code, 'keydown'], [code, 'keyup'],
  ]));
}
let browser;
try {
  browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const active = () => page.evaluate(() => document.activeElement.id);
  const waitForFullscreen = expected => page.waitForFunction(value => !!document.fullscreenElement === value, {}, expected);
  const toggle = '#fullscreenToggle';
  await page.waitForFunction(() => document.activeElement.id === 'gameFrame', {timeout: 5000}).catch(error => {
    assert.deepEqual(errors, []);
    throw error;
  });
  for (const activate of [() => page.click(toggle), async () => {
    await page.focus(toggle);
    await page.keyboard.press('Enter');
  }]) {
    await activate();
    await waitForFullscreen(true);
    await activate();
    await waitForFullscreen(false);
    await verifyGameplayInput(page);
  }

  await page.click(toggle);
  await waitForFullscreen(true);
  await page.focus('#settings');
  await page.evaluate(() => document.exitFullscreen());
  await waitForFullscreen(false);
  assert.equal(await active(), 'settings', 'fullscreen exit preserves focus in a launcher field');
  await page.keyboard.type('settings');
  assert.equal(await page.$eval('#settings', input => input.value), 'settings');

  await page.setViewport({width: 844, height: 390, isMobile: true, hasTouch: true});
  await page.waitForSelector(toggle);
  await page.tap(toggle);
  await waitForFullscreen(true);
  await page.tap(toggle);
  await waitForFullscreen(false);
  await verifyGameplayInput(page);
  assert.deepEqual(errors, []);
  console.log('PASS TH05 fullscreen toggle by mouse, keyboard and emulated touch; launcher field keeps focus');
} finally {
  await browser?.close();
  server.close();
}
