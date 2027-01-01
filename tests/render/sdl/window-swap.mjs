// Run with EMSDK and Playwright as for tests/render/render-equivalence.mjs.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import test from 'node:test';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {compileRenderer} from './compile.mjs';

for (const port of ['th08', 'th08-mp', 'th09', 'th10', 'th10-mp', 'th13', 'th13-mp']) {
  test(port + ' SDL window swap', async t => {
    const root = resolve(import.meta.dirname, '../../../ports', port);
    const {loader, wasm} = compileRenderer(root, {swapFailure: true});
    const browser = await launchBrowser();
    t.after(() => browser.close());
    // TH08 loading and TH10 interpolated draws both read the immediate result.
    const modes = port.startsWith('th08') || port.startsWith('th10') ? [false, true] : [false];
    for (const immediate of modes) for (const loss of [false, true]) {
      const operation = immediate ? 'immediate' : 'deferred';
      await t.test(operation + (loss ? ' lost WebGL context' : ' SDL swap failure'), async sub => {
        const page = await browser.newPage();
        sub.after(() => page.close());
        await page.route('**/*', route => {
          switch (new URL(route.request().url()).pathname) {
            case '/': return route.fulfill({contentType: 'text/html', body: '<canvas id="screen" width="640" height="480"></canvas>'});
            case '/fixture.mjs': return route.fulfill({contentType: 'text/javascript', body: loader});
            case '/fixture.wasm': return route.fulfill({contentType: 'application/wasm', body: wasm});
            default: return route.abort();
          }
        });
        await page.goto('http://127.0.0.1/');
        const rows = await page.evaluate(async ({version, loss, immediate}) => {
          const canvas = document.querySelector('canvas');
          const {default: create} = await import('/fixture.mjs');
          let core;
          await create({canvas, async instantiateWasm(imports, ready) {
            const {module, instance} = await WebAssembly.instantiateStreaming(fetch('/fixture.wasm'), imports);
            core = instance.exports;
            ready(instance, module);
            return core;
          }});
          if (!core.fixture_create(version, 640, 480, 21)) throw Error('SDL fixture initialization failed');
          try {
            const gl = canvas.getContext('webgl2');
            const result = [];
            function record(ok) {
              const count = new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5];
              const bytes = new Uint8Array(core.memory.buffer, core.sdl_error());
              result.push([ok, count, new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)))]);
            }
            function submit(fail = false) {
              if (!immediate) core.fixture_present();
              if (fail) {
                if (loss) gl.getExtension('WEBGL_lose_context').loseContext();
                else core.fixture_fail_swap();
              }
              record(immediate ? core.fixture_present() : core.sdl_commit());
            }
            core.sdl_defer(immediate ? 0 : 1);
            record(core.sdl_commit()); // No pending image.
            core.fixture_clear(1, 0xff3366cc, 1, 0, 0, 0);
            for (let i = 0; i < 2; i++) {
              submit();
              const pixel = new Uint8Array(4);
              gl.readPixels(320, 240, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
              if (pixel.join() !== '51,102,204,255') throw Error('Unexpected repeated image: ' + pixel);
            }
            submit(true);
            record(core.sdl_commit()); // No new request, preserve the failure.
            return result;
          } finally {
            core.fixture_destroy();
          }
        }, {version: Number(port.slice(2, 4)), loss, immediate});
        const failure = [0, 2, loss ? 'WebGL context lost' : 'Injected SDL swap failure'];
        assert.deepEqual(rows, [[0, 0, ''], [1, 1, ''], [1, 2, ''], failure, failure]);
      });
    }
  });
}
