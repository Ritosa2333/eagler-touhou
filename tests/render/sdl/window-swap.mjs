// Run with EMSDK and Playwright as for tests/render/render-equivalence.mjs.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import test from 'node:test';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {compileRenderer} from './compile.mjs';

for (const port of ['th06', 'th07', 'th08', 'th08-mp', 'th09', 'th10', 'th10-mp', 'th13', 'th13-mp', 'th16', 'th19']) {
  test(port + ' SDL window swap', async t => {
    const root = resolve(import.meta.dirname, '../../../ports', port);
    const {loader, wasm} = compileRenderer(root, {swapFailure: true});
    const browser = await launchBrowser();
    t.after(() => browser.close());
    // TH08 loading and TH10 interpolated draws both read the immediate result.
    const callback = port === 'th06' || port === 'th07';
    const modes = port.startsWith('th08') || port.startsWith('th10') ? [false, true] : [callback || port === 'th16'];
    for (const immediate of modes) for (const loss of callback ? [false] : [false, true]) {
      const operation = immediate ? 'immediate' : 'deferred';
      const name = callback ? 'failed launch, room return and retry' : operation + (loss ? ' lost WebGL context' : ' SDL swap failure');
      await t.test(name, async sub => {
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
            if (core.fixture_request) {
              let first = 0;
              globalThis.EaglerTouhouFirstFrame = () => ++first;
              const frame = () => [core.fixture_present(), first];
              const launch = () => {
                const ready = core.fixture_request();
                core.fixture_fail_swap();
                return [ready, frame()];
              };
              return {preview: frame(), cancelled: launch(), returned: core.fixture_return(),
                title: frame(), retry: launch(), live: frame(), repeated: frame()};
            }
            const gl = canvas.getContext('webgl2');
            const result = [];
            function record(ok) {
              const count = new Uint32Array(core.memory.buffer, core.sdl_stats(), 6)[5];
              const bytes = new Uint8Array(core.memory.buffer, (core.fixture_error ?? core.sdl_error)());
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
            if (version === 19 && !loss) {
              submit(); // A successful retry retires this swap error.
              gl.getExtension('WEBGL_lose_context').loseContext();
              submit();
            }
            return result;
          } finally {
            core.fixture_destroy();
          }
        }, {version: Number(port.slice(2, 4)), loss, immediate});
        if (callback) {
          assert.deepEqual(rows, {preview: [1, 1], cancelled: [0, [0, 1]], returned: 0,
            title: [1, 1], retry: [0, [0, 1]], live: [1, 2], repeated: [1, 2]});
          return;
        }
        const failure = [0, 2, loss ? 'WebGL context lost' : 'Injected SDL swap failure'];
        const expected = [[0, 0, ''], [1, 1, ''], [1, 2, ''], failure, failure];
        if (port === 'th19' && !loss) expected.push([1, 3, ''], [0, 3, 'WebGL context lost']);
        assert.deepEqual(rows, expected);
      });
    }
  });
}
