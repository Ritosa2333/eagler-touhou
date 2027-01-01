import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {port} from '../port.mjs';

const build = join(process.env.TH13_SDL3_BUILD_DIR ?? join(port, 'web/artifacts'), 'sdl3');

// Blank bank, as in ui_test_fixtures.hpp. Loading uses scripts 0 and 17.
// The first title steps also need sprite 0 and scripts 89 and 94.
function blankBank() {
  const scripts = 95, sprite = 68 + scripts * 8, first = sprite + 20, name = first + scripts * 16;
  const bytes = Buffer.alloc(name + 2);
  bytes.writeUInt32LE(8, 0);
  bytes.writeUInt16LE(1, 4);
  bytes.writeUInt16LE(scripts, 6);
  bytes.writeUInt16LE(64, 10);
  bytes.writeUInt16LE(64, 12);
  bytes.writeUInt16LE(5, 14);
  bytes.writeUInt32LE(name, 16);
  bytes.writeUInt32LE(sprite, 64);
  bytes.write('@', name);
  for (let i = 0; i < scripts; i++) {
    const offset = first + i * 16;
    bytes.writeUInt32LE(offset, 68 + i * 8 + 4);
    bytes.writeInt16LE(3, offset); // Wait.
    bytes.writeUInt16LE(8, offset + 2);
    bytes.writeInt16LE(-1, offset + 8); // Stop.
    bytes.writeUInt16LE(8, offset + 10);
  }
  return [...bytes];
}

function silentSample() {
  const bytes = Buffer.alloc(46);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); // PCM, mono.
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(88200, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(2, 40);
  return [...bytes];
}

test('TH13 reports failed swaps during startup and manual frame capture', async t => {
  const {audioAssets} = await import(pathToFileURL(join(port, 'web/sdl-runtime/runtime-assets.mjs')));
  const sounds = audioAssets.filter(name => name.endsWith('.wav'));
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const phase of ['initial image', 'redraw', 'manual frame']) {
    await t.test(phase, async sub => {
      const page = await browser.newPage();
      sub.after(() => page.close());
      await page.route('**/*', route => {
        switch (new URL(route.request().url()).pathname) {
          case '/': return route.fulfill({contentType: 'text/html', body: '<canvas id="canvas" width="640" height="480"></canvas>'});
          case '/th13-sdl.mjs': return route.fulfill({contentType: 'text/javascript', body: readFileSync(join(build, 'th13-sdl.mjs'))});
          case '/th13-sdl.wasm': return route.fulfill({contentType: 'application/wasm', body: readFileSync(join(build, 'th13-sdl.wasm'))});
          default: return route.abort();
        }
      });
      await page.goto('http://127.0.0.1/');
      const {rows, world, work, frames} = await page.evaluate(async ({phase, bank, sounds, sample}) => {
        const {default: create} = await import('/th13-sdl.mjs');
        const rows = [], world = [], work = [], frames = [];
        const canvas = document.querySelector('canvas');
        const mod = await create({
          canvas,
          onGameFrame: ok => frames.push(ok),
          onGameWorkFrame: ({source, simulated, rollback, presentations, ok}) =>
            work.push([source, simulated, rollback, presentations, ok]),
        });
        mod.FS.mkdirTree('/assets');
        for (const name of ['sig.anm', 'ascii.anm', 'text.anm']) mod.FS.writeFile('/assets/' + name, Uint8Array.from(bank));
        function record(ok) {
          const count = new Uint32Array(mod.HEAPU8.buffer, mod._th13_debug_stats(), 6)[5];
          rows.push([ok, count, mod.UTF8ToString(mod._th13_error())]);
          world.push([mod._th13_frame(), ...new Int32Array(mod.HEAPU8.buffer, mod._th13_probe_state(), 16)]);
        }
        function loseNextSwap() {
          const proto = WebGL2RenderingContext.prototype, blit = proto.blitFramebuffer;
          proto.blitFramebuffer = function (...args) {
            blit.apply(this, args);
            if (this.canvas === canvas && !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) {
              proto.blitFramebuffer = blit;
              this.getExtension('WEBGL_lose_context').loseContext();
            }
          };
        }
        if (phase === 'manual frame') {
          for (const name of ['effect.anm', 'title.anm', 'title_v.anm', 'help.anm'])
            mod.FS.writeFile('/assets/' + name, Uint8Array.from(bank));
          for (const name of sounds) mod.FS.writeFile('/assets/' + name, Uint8Array.from(sample));
          // The first manual call finishes loading. These four swaps do not step the title.
          if (!mod._th13_prepare_loading() || !mod._th13_initialize() ||
              !mod._th13_draw_startup(120) || !mod._th13_draw_startup(60) || !mod._th13_debug_frame())
            throw Error(mod.UTF8ToString(mod._th13_error()));
          record(mod._th13_debug_frame());
          record(mod._th13_debug_frame_present(0));
          loseNextSwap();
          record(mod._th13_debug_frame());
          return {rows, world, work, frames};
        }
        // SDL creates the context inside prepare_loading.
        if (phase === 'initial image') loseNextSwap();
        record(mod._th13_prepare_loading());
        if (phase === 'redraw') {
          record(mod._th13_draw_startup(0));
          canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
          record(mod._th13_draw_startup(0));
        }
        return {rows, world, work, frames};
      }, {phase, bank: blankBank(), sounds, sample: silentSample()});
      if (phase === 'manual frame') {
        assert.deepEqual(rows, [[1, 5, ''], [1, 5, ''], [0, 5, 'WebGL context lost']]);
        assert.deepEqual(frames, [1, 1, 0]);
        assert.deepEqual(world.map(snapshot => snapshot[0]), [1, 2, 3]);
        return;
      }
      const first = phase === 'initial image';
      assert.deepEqual(rows, first
        ? [[0, 0, 'WebGL context lost']]
        : [[1, 1, ''], [1, 2, ''], [0, 2, 'WebGL context lost']]);
      assert.deepEqual(work, first
        ? [[4, 0, 0, 0, false]]
        : [[4, 0, 0, 1, true], [6, 0, 0, 1, true], [6, 0, 0, 0, false]]);
      assert.deepEqual(frames, []);
      assert.equal(world[0][0], 0);
      for (const snapshot of world) assert.deepEqual(snapshot, world[0]);
    });
  }
});
