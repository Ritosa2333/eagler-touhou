// Run after build-eagler.mjs with both Unicode story catalogs.
import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {extname, resolve, sep} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';

const require = createRequire(new URL('../../../launcher/package.json', import.meta.url));
const runtime = resolve(import.meta.dirname, '../build-eagler');
const data = await readFile(resolve(import.meta.dirname, '../content/th03.data'));
const albumQa = process.env.TH03_TEST_NATIVE_AKYU === '1';
const album = albumQa ? await readFile(resolve(import.meta.dirname, '../content/music/01.ogg')) : null;
const output = resolve(import.meta.dirname, '../.cache/native-story-ui');
await mkdir(output, {recursive:true});
const html = `<!doctype html><meta charset="utf-8"><script>
const protocol = 'eagler-touhou/1', game = 'th03';
window.events = [];
window.__eaglerPrepareManagedRuntimeDataV1 = async () => {
  const buffer = await (await fetch('/data')).arrayBuffer();
  return {buffer, bytes: buffer.byteLength};
};
addEventListener('message', event => { if (event.data?.protocol === protocol) events.push(event.data); });
window.openGame = epoch => {
  document.querySelector('iframe')?.remove();
  const frame = document.createElement('iframe');
  frame.width = 640; frame.height = 400;
  frame.src = '/game/th03.html?runtimeEpoch=' + epoch;
  document.body.append(frame);
};
window.rpc = async (epoch, command, fields = {}) => {
  const target = document.querySelector('iframe').contentWindow;
  const request = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { removeEventListener('message', reply); reject(Error(command + ' timeout')); }, 15000);
    function reply(event) {
      if (event.source !== target || event.data?.request !== request) return;
      clearTimeout(timer); removeEventListener('message', reply);
      if (event.data.ok) resolve(event.data); else reject(Error(event.data.error));
    }
    addEventListener('message', reply);
    target.postMessage({protocol, game, epoch, request, command, ...fields}, location.origin);
  });
};
</script>`;

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/') return res.writeHead(200, {'content-type':'text/html'}).end(html);
  if (path === '/data') return res.end(data);
  if (path === '/album-title' && album) return res.writeHead(200, {'content-type':'audio/ogg'}).end(album);
  const file = resolve(runtime, path.slice('/game/'.length));
  const type = {'.html':'text/html', '.mjs':'text/javascript', '.js':'text/javascript', '.wasm':'application/wasm',
    '.json':'application/json', '.otf':'font/otf', '.ttf':'font/ttf', '.bin':'application/octet-stream'}[extname(file)];
  if (!path.startsWith('/game/') || !file.startsWith(runtime + sep) || !type) return res.writeHead(404).end();
  try {
    const bytes = await readFile(file);
    res.writeHead(200, {'content-type':type}).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await require('puppeteer-core').launch({
    executablePath: await findChromiumExecutable(), headless: true,
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    if (!location.pathname.endsWith('/th03.html')) return;
    window.Audio = class extends window.Audio {
      constructor(...args) { super(...args); window.lastAlbumAudio = this; }
    };
    Object.defineProperty(window, 'createTh03Classic', {configurable: true, set(create) {
      Object.defineProperty(window, 'createTh03Classic', {value: async (...args) => {
        const engine = await create(...args);
        const step = engine._th03_classic_step, present = engine._th03_classic_present;
        engine._th03_classic_step = (bits, ...input) => {
          const result = step(bits, ...input);
          const probe = window.assistProbe;
          if (probe) {
            probe.inputs.push(Boolean(bits & 32));
            const start = engine._th03_classic_audio_commands();
            const end = start + 4 * engine._th03_classic_audio_command_count();
            for (let i = start; i < end; i += 4) {
              // ClassicAudioCommand: dispatch_effect, effect 1 (shot fired).
              if (engine.HEAPU8[i] === 8 && engine.HEAPU8[i + 2] === 1 && !engine.HEAPU8[i + 3]) {
                probe.fired++;
              }
            }
          }
          return result;
        };
        engine._th03_classic_present = phase => {
          const pixels = present(phase);
          const probe = window.assistProbe;
          if (probe && pixels && phase > 0 && phase < 256 && !probe.interpolated) {
            const region = () => {
              const x = engine._th03_classic_point_x(), y = engine._th03_classic_point_y();
              const copy = [];
              for (let row = y - 8; row <= y + 8; row++) {
                const start = pixels + (row * 640 + x - 8) * 4;
                copy.push(...engine.HEAPU8.subarray(start, start + 68));
              }
              return copy;
            };
            const interpolated = region();
            present(256);
            const current = region();
            probe.interpolated = interpolated.some((channel, i) => channel !== current[i]);
            present(phase);
          }
          return pixels;
        };
        return engine;
      }});
    }});
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  const rpc = (epoch, command, fields) => page.evaluate((...args) => window.rpc(...args), epoch, command, fields);
  const gameFrames = (frame, target) => frame.waitForFunction(async target =>
    (await import('./managed-native-solo.mjs')).managedAPI.health().gameFrame >= target, {}, target);
  const state = frame => frame.evaluate(async () => (await import('./managed-native-solo.mjs')).managedAPI.health());
  const scene = (frame, scene) => frame.waitForFunction(async scene =>
    (await import('./managed-native-solo.mjs')).managedAPI.health().scene === scene, {}, scene);
  const crop = (frame, bounds) => frame.$eval('canvas', async (canvas, bounds) => {
    const pixels = canvas.getContext('2d').getImageData(...bounds).data;
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).join(',');
  }, bounds);
  const value = frame => crop(frame, [302, 272, 108, 16]);
  async function press(frame, key) {
    const tick = (await state(frame)).gameFrame;
    await page.keyboard.down(key);
    await gameFrames(frame, tick + 5);
    await page.keyboard.up(key);
    await gameFrames(frame, tick + 30);
  }
  async function checkAssists(frame) {
    await scene(frame, 9);
    await frame.evaluate(() => { window.assistProbe = {inputs: [], fired: 0, interpolated: false}; });
    const start = (await state(frame)).gameFrame;
    await page.keyboard.down('KeyZ');
    await gameFrames(frame, start + 28);
    await page.keyboard.up('KeyZ');
    const {inputs, fired} = await frame.evaluate(() => window.assistProbe);
    const shots = inputs.flatMap((shot, i) => shot ? [i] : []);
    assert.ok(shots.length >= 5, 'holding Z repeats in the story battle');
    assert.ok(shots.slice(1).every((shot, i) => shot - shots[i] === 4), 'rapid fire sends one pulse every four ticks');
    assert.ok(fired >= 4, `native gameplay fired ${fired} shots while holding Z`);

    async function move(key, slow) {
      const before = await state(frame);
      if (slow) await page.keyboard.down('Space');
      await page.keyboard.down(key);
      await gameFrames(frame, before.gameFrame + 11);
      const after = await state(frame);
      await page.keyboard.up(key);
      if (slow) await page.keyboard.up('Space');
      assert.equal(after.player.focused, slow);
      return Math.abs(after.player.x - before.player.x);
    }
    const normal = await move('ArrowRight', false);
    const slow = await move('ArrowLeft', true);
    assert.ok(slow > 0 && slow < normal * .8, `Space slows movement (${slow} vs ${normal} pixels)`);
    assert.equal(await frame.evaluate(() => window.assistProbe.interpolated), true, 'story canvas receives an intermediate frame while moving');
    await frame.evaluate(() => { delete window.assistProbe; });
  }
  async function openOptions(epoch, pageIndex, music = 'none') {
    await page.evaluate(epoch => window.openGame(epoch), epoch);
    await page.waitForFunction(epoch => events.some(event => event.epoch === epoch && event.event === 'ready'), {}, epoch);
    await rpc(epoch, 'configure', {music, options:{musicSource:'original'}});
    if(music==='ogg')await page.evaluate(async epoch=>{
      const audio=await (await fetch('/album-title')).blob();
      const {tracks}=await (await fetch('/game/bgm/akyu/manifest.json')).json(),title=tracks['op-m26'];
      const url=URL.createObjectURL(audio);
      try{await window.rpc(epoch,'resources',{resources:[{path:'/bgm/akyu/01.ogg',url,bytes:title.bytes,sha256:title.audioSha256}]});}
      finally{URL.revokeObjectURL(url);}
    },epoch);
    await rpc(epoch, 'launch');
    const frame = page.frames().find(frame => frame.url().endsWith('runtimeEpoch=' + epoch));
    await gameFrames(frame, 150);
    assert.equal((await state(frame)).scene, 1);
    await frame.$eval('canvas', canvas => canvas.focus());
    for (let i = 0; i < 7; i++) await press(frame, 'ArrowDown');
    await press(frame, 'KeyZ');
    assert.equal((await state(frame)).scene, 2);
    for (let i = 0; i < pageIndex; i++) await press(frame, 'ArrowDown');
    await press(frame, 'KeyZ');
    return frame;
  }
  const openLanguage = epoch => openOptions(epoch, 4);
  async function viewChinese(frame, locale) {
    const shot = async screen => (await frame.$('canvas')).screenshot({path:resolve(output, locale+'-'+screen+'.png')});
    await shot('language');
    await press(frame, 'Escape');
    await shot('categories');
    const categories = await crop(frame, [248, 272, 96, 96]);
    await press(frame, 'ArrowUp');
    await press(frame, 'KeyZ');
    await shot('audio');
    await press(frame, 'Escape');
    await press(frame, 'Escape');
    await scene(frame, 1);
    // The returning title highlights Options; Down traverses Quit to Story.
    await press(frame, 'ArrowDown');
    await press(frame, 'ArrowDown');
    await press(frame, 'Enter');
    await scene(frame, 3);
    await gameFrames(frame, (await state(frame)).gameFrame + 60);
    await shot('characters');
    const names = await crop(frame, [268, 136, 104, 140]);
    await press(frame, 'KeyX');
    await frame.waitForFunction(async () =>
      (await import('./managed-native-solo.mjs')).managedAPI.health().scene !== 3);
    const splashStart = (await state(frame)).gameFrame;
    await gameFrames(frame, splashStart + 45);
    await shot('stage');
    await press(frame, 'Enter');
    const playing = () => frame.waitForFunction(async () =>
      (await import('./managed-native-solo.mjs')).managedAPI.health().player?.x >= 0);
    await playing();
    const unpaused = await crop(frame, [192, 128, 256, 112]);
    await press(frame, 'Escape');
    await shot('pause');
    const pause = await crop(frame, [192, 128, 256, 112]);
    assert.notEqual(pause, unpaused, 'Escape draws the in-game pause overlay');
    await press(frame, 'Enter');
    await playing();
    await checkAssists(frame);
    return {categories, names, pause};
  }

  const frame = await openLanguage(1);
  const values = [await value(frame)];
  for (const key of ['KeyZ', 'ArrowRight', 'ArrowRight']) {
    await press(frame, key);
    values.push(await value(frame));
  }
  assert.equal(new Set(values).size, 4);
  await press(frame, 'Escape');
  await press(frame, 'Escape');
  await frame.waitForFunction(async () => (await import('./managed-native-solo.mjs')).managedAPI.health().scene === 1);
  await rpc(1, 'sync');
  const {bytes} = await rpc(1, 'read', {path:'PODD.CFG'});
  assert.equal(bytes[19] >> 4, 2, 'Traditional Chinese saved to browser storage');
  await rpc(1, 'network-cancel');
  const traditional = await openLanguage(2);
  assert.equal(await value(traditional), values[3], 'the separate browser game instance restored the selection');
  const hant = await viewChinese(traditional, 'zh-TW');
  await rpc(2, 'network-cancel');
  const pending = await openLanguage(3);
  await press(pending, 'ArrowLeft');
  assert.equal(await value(pending), values[2]);
  await press(pending, 'Escape');
  await press(pending, 'Escape');
  await pending.waitForFunction(async () => (await import('./managed-native-solo.mjs')).managedAPI.health().scene === 1);
  await rpc(3, 'network-cancel');
  const simplified = await openLanguage(4);
  const hans = await viewChinese(simplified, 'zh-CN');
  assert.notEqual(hant.categories, hans.categories, 'Chinese scripts use distinct settings labels');
  assert.notEqual(hant.names, hans.names, 'Chinese scripts use distinct character names');
  assert.notEqual(hant.pause, hans.pause, 'Chinese scripts use distinct paused labels');
  if (albumQa) {
    await rpc(4, 'network-cancel');
    const audio = await openOptions(5, 3, 'ogg');
    for(let n = 0; n < 3; n++) await press(audio, 'ArrowDown');
    await press(audio, 'ArrowLeft'); // Follow frontend → Akyu (backward wrap)
    await audio.waitForFunction(() => window.lastAlbumAudio?.src.startsWith('blob:') &&
      window.lastAlbumAudio.currentTime > .25, {timeout:10000});
    await press(audio, 'ArrowLeft'); // Akyu → Original
    assert.equal(await audio.evaluate(() => window.lastAlbumAudio.paused), true);
    await audio.waitForFunction(async () => {
      const {audio}=(await import('./managed-native-solo.mjs')).managedAPI.health();
      return audio.state==='running'&&audio.musicPlaying;
    }, {timeout:10000});
    await press(audio, 'KeyZ'); // Original → Akyu again
    await audio.waitForFunction(() => window.lastAlbumAudio?.currentTime > .25 && !window.lastAlbumAudio.paused);
    await press(audio, 'Escape');
    await press(audio, 'Escape');
    await rpc(5, 'sync');
    const {bytes} = await rpc(5, 'read', {path:'PODD.CFG'});
    assert.equal(bytes[22] >> 1, 2, 'soundtrack written to browser save');
    console.log('PASS native soundtrack switch plays live Opus and original FM');
  }
  assert.deepEqual(await page.evaluate(() => events.filter(event => event.event === 'error')), []);
  assert.deepEqual(await page.evaluate(() => events.filter(event => event.event === 'music-error')), []);
  assert.deepEqual(errors, []);
  console.log('TH03 browser: settings, character select, entry, pause, rapid fire, slow movement and interpolation passed');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
