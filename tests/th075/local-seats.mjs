// node tests/th075/local-seats.mjs <ordinary package> <ordinary tests/th075/build-browser.mjs output>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';

const require = createRequire(new URL('../../launcher/package.json', import.meta.url));
const {build} = require('esbuild');
const puppeteer = require('puppeteer-core');
const [runtime, harness] = process.argv.slice(2);
if (!runtime || !harness) throw Error('Supply the ordinary th075 package and test harness directories');
const files = JSON.parse(readFileSync(resolve(runtime, 'runtime-files.json'))).files;
const {outputFiles} = await build({
  entryPoints: [resolve(import.meta.dirname, '../../launcher/src/launcher/keyboard-mapping.mts')],
  bundle: true, format: 'esm', write: false,
});
const origin = 'http://127.0.0.1';
const browser = await puppeteer.launch({executablePath: await findChromiumExecutable(), headless: true});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const {origin: site, pathname} = new URL(request.url());
    if (site !== origin) return request.abort();
    const name = pathname.slice(1);
    if (!name) return request.respond({contentType: 'text/html', body: '<!doctype html><body></body>'});
    if (name === 'mapping.mjs') return request.respond({contentType: 'text/javascript', body: outputFiles[0].text});
    const diagnostic = name === 'th075.mjs' || name === 'th075-harness.wasm';
    if (!diagnostic && !Object.hasOwn(files, name)) return request.respond({status: 404});
    const file = diagnostic ? resolve(harness, name === 'th075.mjs' ? 'th075-harness.mjs' : name) : resolve(runtime, name);
    const types = {html: 'text/html', css: 'text/css', wasm: 'application/wasm', js: 'text/javascript', mjs: 'text/javascript'};
    return request.respond({contentType: types[name.split('.').at(-1)] || 'application/octet-stream', body: readFileSync(file)});
  });
  await page.goto(origin);
  await page.evaluate(async () => {
    const {KeyboardMapping, keyboardMappingSchema} = await import('/mapping.mjs');
    const game = 'th075', protocol = 'eagler-touhou/1', epoch = 1;
    window.__eaglerPrepareManagedRuntimeDataV1 = async () => ({
      th075Resources: {paths: [], read: async () => new Uint8Array()},
    });
    const frame = document.createElement('iframe');
    function waitFor(match) {
      return new Promise((done, fail) => {
        const timeout = setTimeout(() => fail(Error('No shell response')), 15000);
        function receive({source, data}) {
          if (source !== frame.contentWindow || data?.game !== game || data.epoch !== epoch) return;
          if (!match(data) && data.event !== 'error') return;
          clearTimeout(timeout);
          removeEventListener('message', receive);
          if (data.error || data.ok === false) fail(Error(data.error)); else done();
        }
        addEventListener('message', receive);
      });
    }
    const ready = waitFor(data => data.event === 'ready');
    frame.src = '/th075.html?runtimeEpoch=1&managedData=1';
    document.body.append(frame);
    await ready;
    const target = frame.contentWindow;
    const context = {target, game, epoch, launched: true, spectator: false};
    const mapping = new KeyboardMapping(() => ({KeyA: 'KeyZ', KeyS: 'KeyZ'}));
    target.__eaglerKeyboardMapping = {
      schema: keyboardMappingSchema, protocol, game, epoch, origin: location.origin,
      map: (event, down, source, profile) => mapping.map(event, down, source, profile, context),
      clear: () => mapping.clear(), supports: code => mapping.supports(code),
    };
    // Only asset-dependent scene startup and rendering are bypassed. The
    // packaged shell, keyboard bridge, settings reader and input sampler run.
    const core = target.Module;
    const call = core.ccall;
    core.ccall = (name, ...args) => ['th075_initialize', 'th075_tick'].includes(name) ? 1 : call(name, ...args);
    for (const command of ['configure', 'launch']) {
      const response = waitFor(data => data.request === command);
      target.postMessage({protocol, game, epoch, command, request: command, music: 'none'}, location.origin);
      await response;
    }
    target.document.querySelector('canvas').focus();
  });
  const sample = async (seat = 0) => page.evaluate(player => frames[0].Module._th075_probe_local_seats(player, 0, 0), seat);
  const {keyboard} = page;
  assert.equal(await sample(), 0);
  await keyboard.down('g');
  await keyboard.down('ArrowRight');
  assert.equal(await sample(), 0x0201);
  await keyboard.up('g');
  assert.equal(await sample(), 0x0200);
  await keyboard.down('a');
  await keyboard.down('s');
  assert.equal(await sample(0), 0x0210);
  assert.equal(await sample(1), 0x1200);
  await keyboard.up('a');
  assert.equal(await sample(1), 0x1200);
  await keyboard.up('s');
  assert.equal(await sample(1), 0x0200);
  await keyboard.down('q');
  assert.equal(await sample(1), 0x0210);
  await page.evaluate(() => frames[0].dispatchEvent(new Event('blur')));
  assert.equal(await sample(1), 0);
  await keyboard.up('q');
  await keyboard.up('ArrowRight');
  // Imported settings swap the raw left and right keys between seats.
  await page.evaluate(() => {
    const core = frames[0].Module;
    const pointer = core._malloc(90);
    try {
      core.HEAPU8.fill(0, pointer, pointer + 90);
      core.HEAPU8[pointer + 4] = 205;
      core.HEAPU8[pointer + 48] = 34;
      if (core._th075_probe_local_seats(0, pointer, 90) !== 0) throw Error('Imported config rejected');
    } finally {
      core._free(pointer);
    }
  });
  await keyboard.down('g');
  assert.equal(await sample(), 0x0200);
  await keyboard.down('ArrowRight');
  assert.equal(await sample(), 0x0201);
  await keyboard.up('g');
  assert.equal(await sample(), 1);
  await keyboard.up('ArrowRight');
  assert.equal(await sample(), 0);
  assert.deepEqual(errors, []);
  console.log('th075 ordinary seats passed in ' + await browser.version());
} finally {
  await browser.close();
}
