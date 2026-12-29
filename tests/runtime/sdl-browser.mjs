// Serve one verified release at a time. Keep the browser's module graph and
// paths intact, including any previous loader and module names.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { HOST_PROTOCOL, PRODUCT_GAMES, sdlProgramFiles } from '../../common/contracts/product-catalog.mjs';
import { verifyRuntimeRelease } from '../../launcher/lib/runtime-release.mjs';
import { verifyRuntimeDelivery } from '../../tools/browser/verified-runtime.mjs';

const contentTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

export async function serveSdlRelease({ game, root, data, fonts, mapper }) {
  const { games } = await verifyRuntimeRelease(root, { requiredGames: [game] });
  const samples = { normal: games[game].runtime };
  if (PRODUCT_GAMES[game].multiplayerRuntime) samples.multiplayer = games[game].multiplayerRuntime;
  const html = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#222}iframe{width:640px;height:480px;border:0}</style>
<input id="launcher-editor"><iframe id="runtime"></iframe>
<script type="module">
const game = ${JSON.stringify(game)}, protocol = ${JSON.stringify(HOST_PROTOCOL)}, epoch = 1;
const runtime = document.querySelector('#runtime');
window.events = [];
window.__eaglerPrepareManagedRuntimeDataV1 = async () => {
  const buffer = await (await fetch('/data')).arrayBuffer();
  return {buffer, bytes: buffer.byteLength};
};
window.rpc = (command, fields = {}) => new Promise((yes, no) => {
  const request = crypto.randomUUID();
  const timer = setTimeout(() => {
    removeEventListener('message', listen);
    no(Error(command + ' timeout'));
  }, 90000);
  function listen(event) {
    if (event.source !== runtime.contentWindow || event.data?.request !== request) return;
    clearTimeout(timer);
    removeEventListener('message', listen);
    event.data.ok ? yes(event.data) : no(Error(event.data.error));
  }
  addEventListener('message', listen);
  runtime.contentWindow.postMessage({protocol, game, epoch, command, request, ...fields}, location.origin);
});
addEventListener('message', event => {
  if (event.source === runtime.contentWindow && event.data?.game === game && event.data.epoch === epoch)
    events.push(event.data);
});
</script>`;
  const files = new Map();
  for (const sample of Object.values(samples)) {
    for (const name of Object.keys(sample.files))
      files.set('/' + sample.root + '/' + name, resolve(root, sample.root, name));
  }
  for (const name of ['msgothic.ttc', 'unifont.otf']) files.set('/shared/' + name, resolve(fonts, name));
  files.set('/data', resolve(data));
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (path === '/') return response.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
      if (path === '/mapper.mjs' && mapper)
        return response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(mapper);
      if (path === '/favicon.ico') return response.writeHead(204).end();
      if (!files.has(path)) return response.writeHead(404).end();
      response.setHeader('Content-Type', contentTypes[extname(path)] ?? 'application/octet-stream');
      response.end(await readFile(files.get(path)));
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    close: () => new Promise((done) => server.close(done)),
    async open(page, variant) {
      const sample = samples[variant];
      assert(sample, game + ' has no ' + variant + ' release');
      const { loader, wasm } = sdlProgramFiles(game, (name) => Object.hasOwn(sample.files, name));
      const base = origin + '/' + sample.root + '/';
      const delivery = await verifyRuntimeDelivery(page, {
        scriptUrl: base + loader,
        scriptBytes: await readFile(resolve(root, sample.root, loader)),
        wasmName: wasm,
        wasmBytes: await readFile(resolve(root, sample.root, wasm)),
      });
      await page.goto(origin);
      const url = new URL(game + '.html', base);
      url.search = new URLSearchParams({
        hosted: '1',
        managedData: '1',
        runtimeEpoch: '1',
        runtimeVariant: variant,
        manual: '1',
      });
      await page.locator('#runtime').evaluate((frame, src) => {
        frame.src = src;
      }, url.href);
      await page.waitForFunction(() => events.some((e) => e.event === 'ready' || e.event === 'error'), null, {
        timeout: 90000,
      });
      assert.deepEqual(await page.evaluate(() => events.filter((e) => e.event === 'error')), []);
      await delivery.assertComplete();
      for (const receipt of delivery.receipts) {
        const name = receipt.kind === 'script' ? loader : wasm;
        assert.equal(receipt.url, base + name, name);
        assert.equal(receipt.sha256, sample.files[name].sha256, name);
      }
      await page.evaluate(() =>
        rpc('configure', {
          music: 'none',
          language: 'ja',
          options: { thpracEnabled: false, touchEnabled: false, netplayMode: 'off' },
          sharedResources: [
            { path: '/msgothic.ttc', url: '/shared/msgothic.ttc' },
            { path: '/unifont.otf', url: '/shared/unifont.otf' },
          ],
        }),
      );
      const frame = page.frame({ url: url.href });
      assert(frame, game + ': runtime frame changed during startup');
      return {
        frame,
        program: {
          variant,
          generation: sample.generation,
          loader,
          wasm,
          wasmSha256: sample.files[wasm].sha256,
          receipts: delivery.receipts,
        },
      };
    },
  };
}
