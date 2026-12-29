// Only the real TH143 renderer and its shader helpers are served. No game DATA.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';

const puppeteer = createRequire(new URL('../../launcher/package.json', import.meta.url))('puppeteer-core');

const files = new Map([['/', '<!doctype html><canvas></canvas>']]);
for (const name of ['renderer', 'native-blend', 'native-shake', 'screen-transition-pass']) {
  const source = new URL('../../ports/th143/web/' + name + '.mjs', import.meta.url);
  files.set('/' + name + '.mjs', await readFile(source));
}
const server = createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/' ? 'text/html' : 'text/javascript');
  if (files.has(req.url)) res.end(files.get(req.url));
  else res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || await findChromiumExecutable(),
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + server.address().port);
  const result = await page.evaluate(async () => {
    const {createRenderer} = await import('/renderer.mjs');
    const canvas = document.querySelector('canvas'), renderer = createRenderer(canvas);
    const gl = canvas.getContext('webgl');
    const world = document.createElement('canvas');
    world.width = 384;
    world.height = 448;
    const paint = world.getContext('2d');
    const px = (x, y) => {
      const pixel = new Uint8Array(4);
      gl.readPixels(x * 2, canvas.height - 1 - y * 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return [...pixel];
    };
    const textures = new Map();
    const missing = key => {throw Error('Missing texture ' + key);};
    function frame(color, serial, slot = 0) {
      paint.fillStyle = color;
      paint.fillRect(0, 0, world.width, world.height);
      // Layer 24 covers the shutter center in green. The preserved source
      // for the photo and scene preview must still show the world below it.
      const hud = [-606,5,0,1,0, 270,180,100,120,0, 1,0,1,0,1,24];
      const photo = [16000,320,0,120,160, 20,120,60,80,0, 1,1,1,1,0,29];
      const next = [16000,440,0,120,160, 20,210,60,80,0, 1,1,1,1,0,29];
      // Same layout and callback order as SkillCamera.hpp.
      const shutter = [-426,serial,16000,320+120*slot,0, 320,240,90,120,0, 120,160,1280,960,0,100];
      const heap = Float32Array.from([...hud, ...photo, ...(slot ? next : []), ...shutter]);
      renderer.draw(heap, 0, heap.length / 16, textures, missing, world);
      return {world:px(200,240), hud:px(320,240), photo:px(50,160), next:px(50,250), error:gl.getError()};
    }
    renderer.resetScenePreview();
    renderer.requestScenePreview();
    const first = frame('red', 1);
    function samplePreview() {
      const image = renderer.snapshotScenePreview();
      if (!image) return null;
      const center = (image.width * Math.floor(image.height / 2) + Math.floor(image.width / 2)) * 4;
      return [...image.rgba.slice(center, center + 4)];
    }
    const preview = samplePreview();
    const original = frame('blue', 1);
    frame('blue', 2, 1);
    const pair = frame('red', 2, 1);
    renderer.resetScenePreview();
    const cleared = renderer.snapshotScenePreview() === null;
    const retry = frame('blue', 3);
    const second = frame('red', 3);
    renderer.requestScenePreview();
    // Without a HUD draw to mark layer 24 the preview must still use this
    // frame, even if the next frame has a different background and a HUD.
    renderer.draw(new Float32Array(), 0, 0, textures, missing, world);
    const worldOnly = samplePreview();
    frame('blue', 3);
    return {first, preview, original, pair, cleared, retry, second, worldOnly, later:samplePreview()};
  });
  console.log(JSON.stringify(result));
  const red = [255,0,0,255], blue = [0,0,255,255], green = [0,255,0,255];
  for (const frame of [result.first, result.original, result.pair, result.retry, result.second]) {
    assert.equal(frame.error, 0);
    assert.deepEqual(frame.hud, green);
  }
  assert.deepEqual(result.first.world, red);
  assert.deepEqual(result.first.photo, [0,0,0,255]);
  assert.deepEqual(result.preview, red);
  assert.deepEqual(result.original.world, blue);
  assert.deepEqual(result.original.photo, red);
  assert.deepEqual(result.pair.photo, red);
  assert.deepEqual(result.pair.next, blue);
  assert.equal(result.cleared, true);
  assert.deepEqual(result.retry.photo, result.first.photo, 'retry must begin with the same empty photo slot as a fresh scene');
  assert.deepEqual(result.second.photo, blue);
  assert.deepEqual(result.worldOnly, red);
  assert.deepEqual(result.later, red);
} finally {
  await browser?.close();
  server.close();
}
