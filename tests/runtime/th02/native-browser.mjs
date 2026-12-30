// Keep Emscripten FS, IDBFS, the generated loader and the real presentation
// path. Stub the retail boot and provide one test pixel per game callback.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchBrowser} from '../../../tools/browser/launch.mjs';

const runtime = process.argv[2];
assert(runtime, 'Usage: node tests/runtime/th02/native-browser.mjs TH02_RUNTIME');
const {files} = JSON.parse(await readFile(resolve(runtime, 'runtime-files.json')));
const origin = 'http://127.0.0.1:18112';
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname.slice(1);
    if (!path) return route.fulfill({contentType:'text/html', body:
      '<!doctype html><canvas style="width:640px;height:400px"></canvas>'});
    if (path === 'native/content/full-files.json') return route.fulfill({json:[]});
    if (path === 'native/soew-full.mjs' && !url.search)
      return route.fulfill({contentType:'text/javascript', body:`
        import create from './soew-full.mjs?real';
        export default async options => {
          const module = await create(options);
          const pixel = module._malloc(4);
          module.HEAPU32[pixel >>> 2] = 0x4b8e5d;
          globalThis.fixture = {fs:module.FS, steps:0, samples:0};
          return Object.assign(module, {
            _soew_full_start:()=>0, _soew_full_input_scene:()=>0,
            _soew_full_start_confirmed_coop:()=>1, _soew_full_preview_title:()=>{},
            _soew_full_coop_paused:()=>0, _soew_full_coop_track:()=>-1,
            _soew_full_akyu_gain:()=>0, _soew_host_focus:()=>{},
            _soew_host_frame() { ++fixture.steps; options.host.present(pixel,1,1); },
          });
        }
      `});
    if (!Object.hasOwn(files, path)) return route.fulfill({status:404});
    return route.fulfill({path:resolve(runtime,path),
      contentType:path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'});
  });
  const solo = [[38, 0, 255], [19, 1]], player = [[71, 0, 254], [73, 2]];
  for (const [mode, previous, write] of [
    ['solo', [null, null], solo], ['player', [null, null], player],
    ['preview', player, [[11], [12]]], ['spectator', player, [[13], [14]]],
    ['player', player], ['solo', solo],
  ]) {
    await page.goto(origin);
    const result = await page.evaluate(async ({mode, write}) => {
      const {playFull} = await import('./native/full.mjs');
      const canvas = document.querySelector('canvas');
      let framebuffer;
      const context = canvas.getContext('2d', {alpha:false}), draw = context.drawImage;
      context.drawImage = function (source, ...args) {
        if (source instanceof OffscreenCanvas) framebuffer = source;
        return draw.call(this,source,...args);
      };
      const confirmedCoop = ['player','spectator'].includes(mode)
        ? {rules:[],seat:mode === 'spectator' ? -1 : 0,music:0} : undefined;
      const run = await playFull(canvas, undefined, {
        hosted:true, manualFrames:true, confirmedCoop, titleLanguage:mode === 'preview' ? 0 : undefined,
        beforeFrame:() => ++fixture.samples,
      });
      const fs = fixture.fs;
      const files = ['/soew/save/slot.dat','/soew/rep/tape.rep'];
      const previous = files.map(file => fs.analyzePath(file).exists ? [...fs.readFile(file)] : null);
      if (write) {
        files.forEach((file, index) => fs.writeFile(file, Uint8Array.from(write[index])));
        await run.sync();
      }
      const redraw = target => {
        context.clearRect(0,0,1,1);
        if (target === framebuffer) framebuffer.getContext('2d').clearRect(0,0,1,1);
        const {samples, steps} = fixture;
        target.dispatchEvent(new Event('contextrestored'));
        return {pixel:[...context.getImageData(0,0,1,1).data],
          samples:fixture.samples - samples, steps:fixture.steps - steps};
      };
      const restored = redraw(canvas), offscreen = redraw(framebuffer);
      run.stop();
      return {previous, restored, offscreen, stopped:redraw(canvas), released:redraw(framebuffer)};
    }, {mode, write});
    assert.deepEqual(result.previous,previous,mode + ' storage');
    assert.deepEqual(result.restored,{pixel:[75,142,93,255],samples:0,steps:0},mode + ' redraw');
    assert.deepEqual(result.offscreen, result.restored, mode + ' framebuffer');
    assert.deepEqual(result.stopped,{pixel:[0,0,0,255],samples:0,steps:0},mode + ' stop');
    assert.deepEqual(result.released,result.stopped,mode + ' stopped framebuffer');
    console.log(mode, result.previous);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
