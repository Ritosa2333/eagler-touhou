// Runs the actual TH08/TH10 normal/MP shells, native WASM keyboard table and Launcher mapper.
// Original game data and published code artifacts are explicit local inputs.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { serveSdlRelease } from './sdl-browser.mjs';
import { HOST_PROTOCOL } from '../../common/contracts/product-catalog.mjs';
const { build } = createRequire(new URL('../../launcher/package.json', import.meta.url))('esbuild');
import { launchBrowser } from '../../tools/browser/launch.mjs';
const game = process.argv[2];
assert(
  ['th08', 'th10'].includes(game),
  'Usage: node tests/runtime/keyboard-browser.mjs th08|th10 [normal|multiplayer]',
);
const prefix = game.toUpperCase(),
  repo = resolve(import.meta.dirname, '../..');
const code = process.env[prefix + '_KEYBOARD_RUNTIME_ROOT'],
  data = process.env[prefix + '_TEST_DATA'];
const fonts = process.env[prefix + '_SHARED_FONTS'] || resolve(repo, 'common/fonts');
assert(
  code && data,
  'Set ' + prefix + '_KEYBOARD_RUNTIME_ROOT (runtime release directory) and ' + prefix + '_TEST_DATA',
);
const out = resolve(
  process.env[prefix + '_KEYBOARD_OUTPUT'] ?? resolve(repo, 'artifacts/' + game + '-keyboard-browser'),
);
await mkdir(out, { recursive: true });
const bundle = await build({
    absWorkingDir: repo,
    entryPoints: ['launcher/app/services/player-keyboard.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
  }),
  mapper = bundle.outputFiles[0].contents;
const server = await serveSdlRelease({ game, root: code, data, fonts, mapper });
let browser;
const reports = [];
try {
  browser = await launchBrowser({
    args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const variants = process.argv[3] ? [process.argv[3]] : ['normal', 'multiplayer'];
  for (const variant of variants) {
    assert(['normal', 'multiplayer'].includes(variant), 'Unknown variant ' + variant);
    const context = await browser.newContext(),
      page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const { frame, program } = await server.open(page, variant);
      await page.evaluate(
        async ({ game, variant, protocol }) => {
          const { createPlayerKeyboard } = await import('/mapper.mjs');
          const runtime = document.querySelector('#runtime');
          let launched = false;
          const input = () => ({
            target: runtime.contentWindow,
            targetOrigin: location.origin,
            protocol,
            game,
            epoch: 1,
            launched,
            ready: true,
            spectator: false,
          });
          const owner = createPlayerKeyboard({
            runtime: {
              getInputContext: input,
              getSnapshot: () => ({ ready: true, firstFrame: true }),
              getMidiEventContext: () => ({
                target: runtime.contentWindow,
                document: runtime.contentDocument,
                game,
                epoch: 1,
                music: 'none',
              }),
              postInput: (command, fields) =>
                runtime.contentWindow.__eaglerKeyboardInputBridge.submit({ ...input(), command, ...fields }),
              subscribe: () => () => {},
            },
            window,
            document,
            frame: runtime,
            playerOpen: () => true,
            launcherOwnsTarget: (target) => !!target?.closest?.('input,textarea,select,[contenteditable="true"]'),
            releaseHeldTouchFire() {},
            cancelTouchFunction() {},
            toggleFullscreen() {},
            isPlayerFullscreen: () => false,
            android: false,
          });
          await rpc(variant === 'normal' ? 'launch' : 'prepare-room');
          launched = true;
          owner.rebind();
        },
        { game, variant, protocol: HOST_PROTOCOL },
      );
      const checks = await frame.evaluate((game) => {
        // Retain the production SDL poll and native key table without advancing
        // gameplay. Repeated Z/arrow probes must not navigate the title or quit.
        const { core, app } = window['__' + game + 'Runtime'],
          output = [];
        core.sdl_loop_stop();
        if (game === 'th08') core.close(app);
        const state = (vk) => {
          let address;
          if (game === 'th08') {
            const result = core.sdl_loop_tick(app, 1 / 60, 0);
            if (result !== 1) throw Error('Expected retired calculations with live SDL polling, got ' + result);
            address = core.keyboard(app);
          } else {
            core.sdl_native_input(app);
            // wasm32 Application in platform/Application.hpp starts with a vtable and callback_context,
            // FileSystem& and Input&. InputSnapshot starts with virtual_keys[256].
            const addresses = new DataView(core.memory.buffer);
            if (!app || addresses.getUint32(app + 4, true) !== app) throw Error('Unexpected TH10 Application layout');
            const input = addresses.getUint32(app + 12, true);
            address = core.input_snapshot(input);
          }
          if (!address) throw Error('Native keyboard table missing');
          return new Uint8Array(core.memory.buffer, address, 256)[vk];
        };
        window.pollKey = state;
        const key = (code, down, extra = {}) =>
          window.dispatchEvent(
            new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true, ...extra }),
          );
        for (const [code, vk] of [
          ['ArrowUp', 38],
          ['ShiftLeft', 16],
          ['KeyZ', 90],
        ]) {
          for (const [reason, extra] of [
            ['composition', { isComposing: true, keyCode: 229, key: code }],
            ['shortcut', { altKey: true }],
          ]) {
            core.sdl_keys_clear();
            key(code, true, extra);
            const down = state(vk);
            key(code, false);
            const released = state(vk);
            output.push({ code, reason, down, released });
          }
          const input = document.createElement('input');
          document.body.append(input);
          core.sdl_keys_clear();
          const editing = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
          input.dispatchEvent(editing);
          const down = state(vk);
          input.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
          output.push({
            code,
            reason: 'editing',
            down,
            released: state(vk),
            typingPrevented: editing.defaultPrevented,
          });
          input.remove();
          core.sdl_keys_clear();
          for (let i = 0; i < 30; i++) {
            key(code, true);
            if (!state(vk)) throw Error('Swallowed fresh ' + code);
            key(code, false);
            if (state(vk)) throw Error('Stuck ordinary ' + code);
          }
        }
        core.sdl_keys_clear();
        key('ArrowUp', true);
        state(38);
        window.dispatchEvent(new Event('blur'));
        if (state(38)) throw Error('Blur left native input');
        key('ArrowUp', true, { repeat: true });
        if (state(38)) throw Error('Old repeat rearmed after blur');
        key('ArrowUp', false);
        key('ArrowUp', true);
        if (!state(38)) throw Error('Fresh input swallowed after blur');
        key('ArrowUp', false);
        core.sdl_keys_clear();
        key('ShiftLeft', true);
        key('ShiftRight', true);
        key('ShiftLeft', false);
        const otherShift = state(16);
        key('ShiftRight', false);
        const allShiftReleased = state(16);
        output.push({ otherShift, allShiftReleased });
        const mapping = window.__eaglerKeyboardMapping,
          handoffs = [];
        // Keep the production Launcher port, but exercise attach/detach before UP.
        core.sdl_keys_clear();
        delete window.__eaglerKeyboardMapping;
        key('ArrowUp', true);
        const rawDown = state(38);
        window.__eaglerKeyboardMapping = mapping;
        key('ArrowUp', false);
        const attachedUp = state(38);
        handoffs.push({ change: 'attach', down: rawDown, released: attachedUp });
        core.sdl_keys_clear();
        key('ShiftLeft', true);
        const mappedDown = state(16);
        delete window.__eaglerKeyboardMapping;
        key('ShiftLeft', false);
        const detachedUp = state(16);
        handoffs.push({ change: 'detach', down: mappedDown, released: detachedUp });
        window.__eaglerKeyboardMapping = mapping;
        core.sdl_keys_clear();
        key('KeyZ', true);
        const heldZ = state(90);
        window.__eaglerKeyboardMapping = { ...mapping, epoch: 2 };
        key('KeyZ', false);
        handoffs.push({ change: 'stale', down: heldZ, released: state(90) });
        window.__eaglerKeyboardMapping = mapping;
        core.sdl_keys_clear();
        key('ArrowUp', true);
        const heldUp = state(38);
        window.__eaglerKeyboardMapping = {
          ...mapping,
          map(e, down, source, profile) {
            return mapping.map({ ...e, code: e.code === 'ArrowUp' ? 'ArrowRight' : e.code }, down, source, profile);
          },
        };
        key('ArrowUp', false);
        handoffs.push({ change: 'replace-remapping', down: heldUp, released: state(38) });
        window.__eaglerKeyboardMapping = mapping;
        core.sdl_keys_clear();
        output.push({ handoffs });
        return output;
      }, game);
      await frame.locator('canvas').focus();
      const trusted = [];
      const poll = (vk) => frame.evaluate((vk) => window.pollKey(vk), vk);
      for (const [code, vk] of [
        ['ArrowUp', 38],
        ['ShiftLeft', 16],
        ['KeyZ', 90],
      ]) {
        await page.keyboard.down(code);
        const down = await poll(vk);
        await page.keyboard.up(code);
        const up = await poll(vk);
        assert.deepEqual([down, up], [128, 0], variant + ' trusted ' + code);
        trusted.push({ code, down, up });
      }
      // SDL handles navigation keys inside its own window. Test real text entry in
      // the Launcher separately from the Runtime's rejection of mapped keys.
      const editor = page.locator('#launcher-editor');
      await editor.focus();
      await page.keyboard.down('KeyZ');
      assert.equal(await poll(90), 0, variant + ' editor keydown');
      await page.keyboard.up('KeyZ');
      assert.equal(await poll(90), 0, variant + ' editor keyup');
      assert.equal(await editor.inputValue(), 'z', variant + ' launcher text input');
      for (const row of checks.filter((row) => row.code)) {
        // Directions can arrive with the composition flag from hardware keyboards.
        const direction = row.reason === 'composition' && row.code === 'ArrowUp';
        assert.deepEqual(
          [row.down, row.released],
          [direction ? 128 : 0, 0],
          variant + ' ' + row.reason + ' ' + row.code,
        );
      }
      assert.deepEqual(
        checks.find((row) => 'otherShift' in row),
        { otherShift: 128, allShiftReleased: 0 },
      );
      for (const handoff of checks.at(-1).handoffs) {
        assert.deepEqual([handoff.down, handoff.released], [128, 0], variant + ' ' + handoff.change);
      }
      assert.deepEqual(errors, []);
      assert.equal(await frame.locator('#error').innerText(), '');
      reports.push({ ...program, checks, ordinaryPressReleaseCycles: 90, trustedBrowserKeys: trusted, errors });
      console.log('PASS ' + variant + ' ' + program.wasmSha256);
    } finally {
      await context.close();
    }
  }
  await writeFile(
    resolve(out, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        actualShellAndNative: true,
        game,
        scope:
          'Production shell listeners, Launcher mapper, SDL poll and native key table with gameplay stopped after native initialization',
        reports,
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser?.close();
  await server.close();
}
