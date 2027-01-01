import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {hostedRuntime} from '../runtime/hosted-runtime.mjs';

for (const loss of ['auto-swap', 'auto-wait', 'none', 'preview', 'restored', 'swap', 'waiting', 'native']) {
  test('TH15 checks the room title before confirming a return, loss=' + loss, {timeout: 5000}, async t => {
    const {window, parent, location, ready, events, send} = hostedRuntime('th15');
    location.searchParams.set('managedData', '1');
    parent.__eaglerPrepareManagedRuntimeDataV1 = () => ({buffer: new ArrayBuffer(16)});
    let lost = false;
    const canvas = Object.assign(new EventTarget(), {getContext: () => ({isContextLost: () => lost})});
    const lose = () => canvas.dispatchEvent(new Event('webglcontextlost', {cancelable: true}));
    const document = Object.assign(new EventTarget(), {body: new EventTarget(), querySelector: () => canvas});
    const operations = [];
    const heap = new Uint8Array(1024);
    heap.set(new TextEncoder().encode('title rejected\0'));
    const core = {
      FS: {mkdirTree() {}, symlink() {}, writeFile() {}, mount() {}, syncfs(_, done) { done(); }}, IDBFS: {},
      _th15_music_enabled() {}, _th15_always_hitbox() {}, _th15_limit_presentation() {}, _th15_touch_options() {},
      _th15_render_scale() {}, _th15_prepare_loading: () => 1, _th15_initialize: () => 1, _th15_mp_close() {},
      _th15_keys_clear() {}, _th15_loop_stop() {}, _th15_loop_pause() {}, _th15_save_scores: () => 1,
      _th15_room_return() { operations.push('return'); return 1; },
      HEAPU8: heap, HEAPU32: new Uint32Array(heap.buffer), _th15_mp_error: () => 0,
      _malloc: () => 128, _free() {}, _th15_mp_configure: () => 1, _th15_mp_connect: () => 1,
      _th15_mp_start: () => 1, _th15_mp_replay_save: () => 1, _th15_mp_status: () => 0, _th15_phase: () => 4,
      _th15_room_preview() {
        operations.push('present');
        lost = loss === 'swap' || loss === 'preview' || (loss === 'auto-swap' && operations.includes('return'));
        return lost || loss === 'native' ? 0 : 1;
      },
      _th15_loop_start() {
        operations.push('start');
        if (loss === 'waiting' || (loss === 'auto-wait' && operations.includes('return'))) queueMicrotask(lose);
      },
    };
    Object.assign(globalThis, {window, parent, location, document, makeModule: async ({onGameFrame}) => Object.assign(core, {onGameFrame}),
      requestAnimationFrame: fn => setImmediate(fn),
      fetch: async url => {
        const path = new URL(url, location).pathname;
        if (path === '/resources.json') return Response.json({schema: 'eagler-sdl-resources/1', game: 'th15',
          resources: [{path: '/fonts/cp932.bin', url: './font.bin'}]});
        if (path === '/font.bin') return new Response(new Uint8Array(1));
        assert.equal(path, '/manifest.json');
        return Response.json({game: 'th15', product: 'th15mp', variant: 'multiplayer',
          features: {multiplayer: true}, execution: {sha256: '1'.repeat(64)}});
      },
    });
    t.mock.method(globalThis, 'setInterval', () => {});
    const shell = new URL('../../ports/th15-mp/web/sdl-runtime/shell.mjs?loss=' + loss, import.meta.url);
    const hooks = registerHooks({
      resolve(name, context, next) {
        if (context.parentURL === shell.href) {
          if (name === './th15.mjs') return {url: 'data:text/javascript,export default globalThis.makeModule%3B#' + loss, shortCircuit: true};
          if (name === './startup-branding.mjs') return {url: 'data:text/javascript,export function installStartupBranding(){} export function finishStartupAnimation(){}', shortCircuit: true};
        }
        if (['./save-sync.mjs', './webgl-presentation.mjs', './adonis-calibration.mjs'].includes(name))
          return {url: new URL('../../common/browser/' + name, import.meta.url).href, shortCircuit: true};
        return next(name, context);
      },
      load(url, context, next) {
        const result = next(url, context);
        if (url !== shell.href) return result;
        const marker = "/*TH15_BUILD_INFO*/{version:'development-incomplete',completeGame:false}";
        const source = String(result.source);
        assert.ok(source.includes(marker));
        return {...result, source: source.replace(marker, '{multiplayer:true}')};
      },
    });
    t.after(() => hooks.deregister());
    await import(shell);
    await ready;
    const automatic = loss.startsWith('auto-');
    await send('configure', {music: 'none', options: {replayViewer: !automatic && loss !== 'preview'}});
    if (automatic) {
      await send('prepare-room');
      assert.deepEqual(operations.splice(0), ['present', 'start']);
      await send('configure', {music: 'none', options: {
        netplayMode: 'lan', netplayPlayer: 0, netplayPlayerCount: 2, netplaySeed: 1, netplayDifficulty: 0,
        netplayUrl: 'ws://relay.invalid/?room=th15mp-test&run=1', netplayLoadouts: [{character: 0, shot: 0}, {character: 1, shot: 0}],
      }});
      await send('launch', {launchSerial: 1});
      core.onGameFrame(true, 1, 1, true);
      // First let the internal save finish. A successful swap then awaits requestAnimationFrame.
      await new Promise(setImmediate);
      if (loss === 'auto-swap') lose();
      else await new Promise(setImmediate);
      assert.deepEqual(operations, loss === 'auto-swap' ? ['start', 'return', 'present'] : ['start', 'return', 'present', 'start']);
      const errors = () => events.filter(e => e.event === 'error').map(e => e.error);
      assert.equal(errors().length, 1);
      assert.match(errors()[0], /图形环境/);
      assert.ok(!events.some(e => e.event === 'room-menu'));
      core.onGameFrame(false);
      assert.equal(errors()[1], 'title rejected');
      return;
    }
    if (loss === 'preview') {
      const reply = await send('prepare-room', {}, false);
      assert.match(reply.error, /图形环境/);
      lose();
      await send('prepare-room', {}, false);
      assert.deepEqual(operations, ['present']);
      assert.ok(!events.some(e => e.event === 'first-frame'));
      return;
    }
    await send('launch', {launchSerial: 1});
    if (loss === 'restored') {
      lose();
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    }
    const reply = await send('return-room', {}, loss === 'none');
    if (loss === 'restored') assert.deepEqual(operations, []);
    else if (loss === 'swap' || loss === 'native') assert.deepEqual(operations, ['return', 'present']);
    else assert.deepEqual(operations, ['return', 'present', 'start']);
    assert.equal(reply.presented, loss === 'none' ? true : undefined);
    if (loss === 'swap') lose();
    if (loss === 'native') assert.match(reply.error, /title rejected/);
    else if (loss !== 'none') assert.match(reply.error, /图形环境/);
    assert.equal(events.filter(e => e.event === 'first-frame').length, 1);
    assert.equal(events.filter(e => e.event === 'error').length, Number(loss !== 'none' && loss !== 'native'));
    await send('sync');
  });
}
