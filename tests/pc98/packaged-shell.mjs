// Load a built runtime in a disposable Chromium context. The synthetic DATA
// only exercises shell setup. Nothing attempts to play the retail assets.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {observeCore} from '../th01/observe-core.mjs';
import {contentPack} from './content-pack.mjs';
import {runtimeFileNames} from '../../launcher/lib/runtime-release.mjs';
import {readFile} from 'node:fs/promises';
import {extname, resolve} from 'node:path';
import {HOST_PROTOCOL} from '../../common/contracts/product-catalog.mjs';
import {launchBrowser} from '../../tools/browser/launch.mjs';

const [game, runtime, data] = process.argv.slice(2);
const titles = {
  th01: {root:'/savesth01', save:'scores.dat', room:'netplay/app.js'},
  th02: {root:'/soew/save', save:'soew-settings.json', room:'managed-native-room.mjs'},
  th04: {root:'/savesth04', save:'MIKO.CFG', room:'netplay/room.js'},
};
assert(Object.hasOwn(titles, game) && runtime,
  'Usage: node tests/pc98/packaged-shell.mjs th01|th02|th04 RUNTIME [DATA]');
const {root, save, room} = titles[game];
const {files} = JSON.parse(await readFile(resolve(runtime, 'runtime-files.json')));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
if (game !== 'th02') {
  assert.equal(runtimeFileNames(game, files).length, Object.keys(files).length);
  for (const name of ['../bad.js','original.exe','vendor/bad.dat','a\\b.js']) {
    assert.throws(() => runtimeFileNames(game, {...files, [name]: {}}));
  }
}

function fixture() {
  const names = game === 'th02'
    ? ['chinese-story-v1.pack','music-room.en.pack','music-room.zh-Hans.pack','music-room.zh-Hant.pack']
    : ['test.bin'];
  return contentPack(game, names.map(name => 'native/content/' + name), Buffer.of(47));
}

// Use the core's own default high scores to distinguish an imported table
// from the managed shell's initially blank table, even before first launch.
async function th01Scores() {
  const {instance} = await WebAssembly.instantiate(await readFile(resolve(runtime, 'game.wasm')), {});
  const core = instance.exports;
  return [...new Uint8Array(core.memory.buffer, core.th_score_data(), core.th_score_size())];
}

const origin = 'http://127.0.0.1:18102';
const browser = await launchBrowser();
try {
  const page = await browser.newPage(), loaded = new Set(), errors = [];
  if (game === 'th01') await page.addInitScript(observeCore);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const name = url.pathname.slice(1);
    if (!name) return route.fulfill({contentType:'text/html', body:`<!doctype html>
    <script>
    window.events = [];
    window.__eaglerPrepareManagedRuntimeDataV1 = async () => ({buffer:await (await fetch('/data')).arrayBuffer()});
    addEventListener('message', e => { if (e.source === frames[0]) events.push(e.data) });
    </script>`});
    if (name === 'data') return route.fulfill(data ? {path:data} : {body:fixture()});
    if (!Object.hasOwn(files, name)) return route.fulfill({status:404});
    const body = await readFile(resolve(runtime, name));
    assert.equal(hash(body), files[name].sha256, name);
    loaded.add(name);
    const contentType = {'.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm',
      '.html':'text/html','.css':'text/css','.json':'application/json'}[extname(name)];
    return route.fulfill({body, contentType});
  });
  let blankScores;
  for (let epoch = 1; epoch <= (save ? 4 : 2); ++epoch) {
    await page.goto(origin);
    loaded.clear();
    const multiplayer = epoch % 2 === 0, variant = multiplayer ? 'multiplayer' : 'normal';
    await page.evaluate(src => {
      const frame = document.createElement('iframe');
      frame.src = src;
      document.body.append(frame);
    }, '/' + game + '.html?runtimeVariant=' + variant + '&runtimeEpoch=' + epoch);
    await page.waitForFunction(() => events.some(e => e.event === 'ready' || e.event === 'error'));
    const ready = await page.evaluate(() => events.find(e => e.event === 'ready' || e.event === 'error'));
    assert.equal(ready.event, 'ready', ready.message);
    assert.equal(ready.saveRoot, root + (multiplayer ? 'mp' : ''));
    assert.equal(ready.roomPreview, multiplayer);
    const modules = [room, 'pc98-spectator-publisher.mjs', ...(game === 'th02'
      ? ['native/network/input-transport.mjs','native/network/managed-transport.mjs',
        'rollback-client.mjs','native-coop-peers.mjs','pc98-local-spectator.mjs']
      : ['managed-preview.mjs','managed-room-layout.mjs'])];
    for (const module of modules)
      assert.equal(loaded.has(module), multiplayer, game + ' ' + variant + ' ' + module);
    if (game === 'th04' && multiplayer && epoch === 2) {
      const notifications = await page.frames()[1].evaluate(async () => {
        const {createManagedRuntime} = await import('./netplay/managed-runtime.js');
        const canvas = document.createElement('canvas'), events = [];
        canvas.getContext('2d'); // Exercise the 2D fallback.
        const worker = createManagedRuntime(canvas, event => events.push(event));
        canvas.dispatchEvent(new Event('contextlost'));
        canvas.dispatchEvent(new Event('contextrestored'));
        worker.stop();
        return events;
      });
      assert.deepEqual(notifications, [], 'canvas loss must not end a room');
      const restored = await page.frames()[1].evaluate(async () => {
        const {createFrameDisplay} = await import('./netplay/frame-display.js');
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', {alpha:false});
        const display = createFrameDisplay(canvas);
        const pixels = new OffscreenCanvas(1,1), brush = pixels.getContext('2d');
        function draw(color) {
          brush.fillStyle = color;
          brush.fillRect(0,0,1,1);
          const bitmap = pixels.transferToImageBitmap();
          display.draw(bitmap);
          display.release(bitmap);
          return bitmap;
        }
        function restore() {
          context.clearRect(0,0,1,1);
          canvas.dispatchEvent(new Event('contextrestored'));
          return [...context.getImageData(0,0,1,1).data];
        }
        const first = draw('#111111'), second = draw('#4b8e5d'), current = restore();
        display.clear(); // Rollback invalidates the old surface.
        const invalidated = restore(), third = draw('#229955');
        display.stop();
        return {current, invalidated, stopped:restore(), widths:[first.width,second.width,third.width]};
      });
      assert.deepEqual(restored, {current:[75,142,93,255], invalidated:[0,0,0,255],
        stopped:[0,0,0,255], widths:[0,0,0]});
    }
    const rpc = async (command, fields = {}) => {
      const reply = await page.evaluate(message => new Promise((yes, no) => {
        const request = crypto.randomUUID();
        const timer = setTimeout(() => no(Error('No reply to ' + message.command)), 5000);
        function listen(e) {
          if (e.source !== frames[0] || e.data?.request !== request) return;
          removeEventListener('message', listen);
          clearTimeout(timer);
          yes(e.data);
        }
        addEventListener('message', listen);
        frames[0].postMessage({...message, request}, location.origin);
      }), {protocol:HOST_PROTOCOL, game, epoch, command, ...fields});
      assert.equal(reply.ok, true, reply.error ?? command);
      return reply;
    };
    if (save) {
      if (game === 'th01' && !multiplayer) {
        const native = await page.frames()[1].evaluate(() => {
          const {core} = window.th01Native;
          return [...new Uint8Array(core.memory.buffer, core.th_score_data(), core.th_score_size())];
        });
        if (epoch === 1) {
          blankScores = native;
          assert.notDeepEqual(blankScores, await th01Scores());
        } else {
          assert.deepEqual(native, await th01Scores());
        }
      }
      const bytes = game === 'th01' ? (multiplayer ? blankScores : await th01Scores()) : [multiplayer ? 53 : 97];
      if (epoch <= 2) {
        assert.deepEqual((await rpc('list')).files, []);
        await rpc('write', {path:save, bytes});
        await rpc('sync');
      }
      assert.deepEqual((await rpc('read', {path:save})).bytes, bytes);
      if (game === 'th04' && !multiplayer) {
        // Exercise the real solo adapter before the viewer opens an emulator.
        const viewer = epoch === 1;
        const options = {replayViewer:true, multiplayerPreflight:!viewer};
        await rpc('configure', {music:'none', language:'ja', options});
        await rpc('launch');
        const denied = /请退出游戏后管理文件/;
        await assert.rejects(rpc('write', {path:save, bytes:[7]}), denied);
        await assert.rejects(rpc('remove', {path:save}), denied);
        assert.deepEqual((await rpc('read', {path:save})).bytes, bytes);
        const path = 'replay/live.th04r';
        const {encodeExternalReplay} = await import('../../ports/th04/web/replay/external-codec.js');
        const tape = await encodeExternalReplay({
          game:'04', language:'jp', boundaryMode:'sleep', runtime:'main', endBoundary:1, identity:'a'.repeat(64),
          result:{memoryHash:'00000000', memorySha256:'b'.repeat(64), memoryBytes:1,
            boundary:1, clockCount:1, extraClockReads:0, endReason:'sleep'},
        }, {clockChunks:[Uint8Array.of(1,0,0,0,0,0,0,0,0)], events:[], disk:Uint8Array.of(1)});
        const replay = [...new Uint8Array(await tape.arrayBuffer())];
        if (viewer) {
          await rpc('write', {path, bytes:replay});
          await assert.rejects(rpc('write', {path, bytes:replay}), /已存在/);
          assert.deepEqual((await rpc('read', {path})).bytes, replay);
          await rpc('remove', {path});
        } else {
          await assert.rejects(rpc('write', {path, bytes:replay}), denied);
          await assert.rejects(rpc('remove', {path}), denied);
        }
      }
    }
    await rpc('network-cancel');
    assert.equal(await page.evaluate(() => events.filter(e => e.event === 'exit').length), 1);
    console.log(game, variant, ready.saveRoot, loaded.size);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
