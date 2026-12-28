// Load the actual published shell and its module graph, including storage,
// without requiring a retail playthrough. The Chromium context is disposable.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {extname, resolve} from 'node:path';
import {HOST_PROTOCOL} from '../../common/contracts/product-catalog.mjs';
import {verifyRuntimeRelease} from '../../launcher/lib/runtime-release.mjs';
import {launchBrowser} from '../../tools/browser/launch.mjs';

const [release, data] = process.argv.slice(2);
assert(release && data, 'Usage: node tests/th03/packaged-browser.mjs RUNTIME_RELEASE TH03_DATA');
const {games: {th03}} = await verifyRuntimeRelease(release, {requiredGames: ['th03']});
const origin = 'http://127.0.0.1:18103';
const entries = {normal: th03.runtime, multiplayer: th03.multiplayerRuntime};
const sources = new Map();
for (const entry of Object.values(entries)) {
  for (const name of Object.keys(entry.files)) {
    const path = entry.root + '/' + name;
    sources.set('/' + path, resolve(release, path));
  }
}
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') {
      return route.fulfill({contentType: 'text/html', body: `<!doctype html>
      <script>
      window.events = [];
      window.__eaglerPrepareManagedRuntimeDataV1 = async () => ({buffer: await (await fetch('/data')).arrayBuffer()});
      addEventListener('message', e => { if(e.source === frames[0]) events.push(e.data); });
      </script>`});
    }
    if (url.pathname === '/data') return route.fulfill({path: data, contentType: 'application/octet-stream'});
    const path = sources.get(url.pathname);
    if (!path) return route.fulfill({status: 404});
    const contentType = {'.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm','.html':'text/html'}[extname(path)];
    return route.fulfill({path, contentType});
  });
  let epoch = 0;
  const open = async variant => {
    await page.goto(origin);
    const entry = entries[variant], base = origin + '/' + entry.root + '/';
    const loaded = new Set();
    const record = request => {
      if (request.url().startsWith(base)) loaded.add(request.url().slice(base.length).split('?')[0]);
    };
    page.on('request', record);
    const src = base + 'th03.html?runtimeVariant=' + variant + '&runtimeEpoch=' + ++epoch;
    await page.evaluate(src => {
      const frame = document.createElement('iframe');
      frame.src = src;
      document.body.append(frame);
    }, src);
    await page.waitForFunction(() => events.some(row => ['ready', 'error'].includes(row.event)));
    const ready = await page.evaluate(() => events.find(row => row.event));
    assert.equal(ready.event, 'ready', ready.message);
    assert.equal(ready.saveRoot, variant === 'normal' ? '/savesth03' : '/savesth03mp');
    assert(loaded.has('managed-native-solo.mjs'));
    for (const module of ['managed-native-room', 'native-match', 'native-match-rollback',
      'native-match-input', 'native-versus-pause', 'native-confirmed-driver', 'native-charge-history',
      'native-lockstep', 'native-rollback', 'managed-transport', 'native-room-recorder']) {
      assert.equal(loaded.has(module + '.mjs'), variant === 'multiplayer', variant + ': ' + module);
    }
    const rpc = async (command, fields = {}, ok = true) => {
      const reply = await page.evaluate(message => new Promise((yes, no) => {
        const request = crypto.randomUUID();
        const timer = setTimeout(() => no(Error('Missing reply for ' + message.command)), 10000);
        function listen(event) {
          if (event.source !== frames[0] || event.data?.request !== request) return;
          clearTimeout(timer);
          removeEventListener('message', listen);
          yes(event.data);
        }
        addEventListener('message', listen);
        frames[0].postMessage({...message, request}, location.origin);
      }), {protocol: HOST_PROTOCOL, game: 'th03', epoch, command, ...fields});
      assert.equal(reply.ok, ok, reply.error || command);
      return reply;
    };
    await rpc('configure', {music: 'none', options: {}});
    if (variant === 'normal') await rpc('prepare-room', {}, false);
    // Exercise module instantiation separately from game startup. Missing
    // retail files must never be treated as evidence of a playable first frame.
    const frame = page.frame({url: src});
    const requests = ['native-classic.js', 'native-classic.wasm'].map(name => page.waitForResponse(base + name));
    await frame.addScriptTag({url: base + 'native-classic.js'});
    await frame.evaluate(async () => {
      const game = await createTh03Classic({locateFile: () => './native-classic.wasm'});
      if (typeof game._th03_classic_step !== 'function' || typeof game._th03_classic_step_pair !== 'function')
        throw Error('Missing TH03 core exports');
    });
    for (const result of await Promise.all(requests)) {
      const name = result.url().slice(base.length), bytes = await result.body();
      assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.files[name].sha256);
    }
    page.off('request', record);
    console.log(variant, ready.saveRoot, loaded.size, entry.root);
    return rpc;
  };
  const path = 'YUME.CFG';
  for (const [variant, value] of [['normal', 38], ['multiplayer', 71]]) {
    const rpc = await open(variant);
    assert.deepEqual((await rpc('list')).files, []);
    await rpc('write', {path, bytes: [value]});
    await rpc('sync');
    await rpc('network-cancel');
    assert.equal(await page.evaluate(() => events.filter(event => event.event === 'exit').length), 1);
  }
  for (const [variant, value] of [['normal', 38], ['multiplayer', 71]]) {
    const rpc = await open(variant);
    assert.deepEqual((await rpc('read', {path})).bytes, [value]);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
