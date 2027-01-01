import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import {targets} from '../../tools/ports/inputs.mjs';
import {checkKeyboardOwnership} from './live-input.mjs';
import {hostedRuntime} from './hosted-runtime.mjs';
import {runtimeErrorText} from '../../common/browser/runtime-inbox.mjs';

test('errors keep the player message even when the stack only contains frames', () => {
  const message = '存档正在使用或无法锁定。请刷新启动页后重试。';
  const frames = 'mount@https://test.invalid/shell.mjs:1:9';
  assert.equal(runtimeErrorText({message, stack:frames}), message + '\n' + frames);
  const trace = 'Error: ' + message + '\n' + frames;
  assert.equal(runtimeErrorText({message, stack:trace}), trace);
  assert.equal(runtimeErrorText({message}), message);
  assert.equal(runtimeErrorText(message), message);
});

const ordinary = ['th08', 'th10', 'th11', 'th16', 'th20'].map(game => ({game, variant: 'normal'}));
for (const selection of [...ordinary, {game: 'th11', variant: 'multiplayer'}]) {
  const [target] = targets(selection);
  const {game, variant} = selection;
  const multiplayer = variant === 'multiplayer';
  test(game + ' ' + variant + ' delivers live input and replies only to this runtime during a blocked save', {timeout: 10000}, async t => {
    const {window, parent, location, ready, send, events} = hostedRuntime(game);
    if (!multiplayer) location.searchParams.delete('runtimeVariant');
    location.searchParams.set('managedData', '1');
    let contextLost = false, loseDuringStartup = false, loopStarts = 0;
    const context = {isContextLost: () => contextLost};
    const canvas = Object.assign(new EventTarget(), {focus() {}, getContext: () => context,
      getBoundingClientRect: () => ({left: 0, top: 0, width: 640, height: 480})});
    const document = Object.assign(new EventTarget(), {
      documentElement: {style: {}}, hidden: false, querySelector: () => canvas,
    });
    window.frameElement = {isConnected: true, contentWindow: window, contentDocument: document};
    const replies = [], actions = [], modules = [], removed = [];
    const post = parent.postMessage;
    parent.postMessage = (message, origin) => {
      if ('request' in message) replies.push({message, origin});
      post(message);
    };
    parent.__eaglerPrepareManagedRuntimeDataV1 = () => ({buffer: new ArrayBuffer(16)});
    Object.assign(globalThis, {window, document, parent, location, innerWidth: 640, innerHeight: 480,
      requestAnimationFrame: queueMicrotask,
      fetch: async path => {
        const url = new URL(path, location);
        if (url.pathname.endsWith('.wasm')) modules.push(url.href);
        return Response.json({game, schema: 'eagler-sdl-resources/1', resources: []});
      }});
    const program = sdlProgramFiles(game);
    t.mock.method(globalThis, 'setInterval', () => {});
    const memory = new WebAssembly.Memory({initial: 1});
    const stats = new Uint32Array(memory.buffer, 128, 6);
    const pauses = [];
    const contacts = [];
    const core = {
      sdl_stats: () => stats.byteOffset, application_error: () => 0, sdl_audio_stats: () => 192,
      memory, allocate: () => 32, graphics_allocate: () => 32, deallocate() {}, graphics_free() {},
      sdl_canvas() {}, sdl_music_enabled() {}, sdl_ogg_decode_mode() {}, sdl_always_hitbox() {},
      sdl_game_open: () => 1, sdl_prepare_loading: () => 1, sdl_draw_loading: () => 1,
      sdl_prepare_total: () => 0, sdl_game_initialize: () => 1, sdl_loop_pause(value) { pauses.push(value); }, sdl_loop_start() {},
      save() {}, application_save() {}, th11_save_scores: () => 1, th11_music_enabled() {},
      th11_always_hitbox() {}, th11_prepare_loading: () => 1, th11_initialize() { if (loseDuringStartup) contextLost = true; return 1; }, th11_phase: () => 0,
      th11_loop_start() { ++loopStarts; }, th11_loop_stop() {}, th11_audio_close() {}, sdl_touch_options() {},
      sdl_key(_, down) { actions.push(down ? 'down' : 'up'); },
      sdl_keys_clear() { actions.push('clear'); },
      sdl_touch(type, id) { contacts.push([type,id]); actions.push('touch'); },
      sdl_touch_controls() { actions.push('controls'); },
      sdl_touch_cancel() { actions.push('cancel'); },
    };
    core.th11_key = core.sdl_key;
    core.th11_keys_clear = core.sdl_keys_clear;
    t.mock.method(WebAssembly, 'instantiateStreaming', async () => ({instance: {exports: core}}));
    const saving = Promise.withResolvers();
    let holdSave = false;
    globalThis.makeModule = async options => {
      await options.instantiateWasm({}, () => {});
      return {SDL3: {}, IDBFS: {}, HEAPU8: new Uint8Array(memory.buffer), FS: {
        mkdirTree() {}, mount() {}, symlink() {}, stat() {}, writeFile() {},
        analyzePath: () => ({exists: true}),
        syncfs(populate, done) { if (populate || !holdSave) done(); else saving.resolve(done); },
        readFile(path) {
          if (path.includes('/replay/')) return new TextEncoder().encode(path.slice(path.indexOf('/replay/') + 1));
          actions.push('read');
          return Uint8Array.of(1, 7);
        },
        unlink(path) { removed.push(path); },
      }};
    };
    const shell = new URL('../../' + target.directory + '/web/sdl-runtime/shell.mjs', import.meta.url).href;
    const stubs = new Map([
      ['./' + program.loader, 'export default globalThis.makeModule'],
      ['./startup-branding.mjs', 'export function installStartupBranding() {} export function finishStartupAnimation() {}'],
      ['./practice.mjs', 'export function createPractice() {}'],
      ['./motion-replay.mjs', 'export const exportReplayName=x=>x, importReplayName=x=>x, validateMotionReplay=()=>true;'],
    ]);
    const hooks = registerHooks({resolve(name, context, next) {
      if (context.parentURL === shell) {
        if (stubs.has(name)) return {url: 'data:text/javascript,' + encodeURIComponent(stubs.get(name)) + '#' + game + variant, shortCircuit: true};
        if (['./runtime-inbox.mjs', './direct-input-bridge.mjs', './save-sync.mjs', './webgl-presentation.mjs'].includes(name)) {
          return {url: new URL('../../common/browser/' + name, import.meta.url).href, shortCircuit: true};
        }
      }
      return next(name, context);
    }});
    t.after(() => hooks.deregister());
    const identity = {protocol: 'eagler-touhou/1', game, epoch: Number(location.searchParams.get('runtimeEpoch'))};
    function postCommand(request, command, fields = {}, overrides = {}) {
      const data = {...identity, request, command, ...fields};
      window.dispatchEvent(Object.assign(new Event('message'), {source: parent, origin: location.origin, data}, overrides));
    }
    await import(shell);
    await ready;
    assert.deepEqual(modules, [new URL(program.wasm, location).href]);
    await send('configure', {music: 'none', options: {touchEnabled: true}});
    if (game === 'th11' || game === 'th20') await t.test('read and remove address the exact listed replay', async () => {
      const path = 'replay/' + (game === 'th11' ? 'Run-A/' : '') + game.toUpperCase() + '_74.RPY';
      const read = async path => new TextDecoder().decode(Uint8Array.from((await send('read', {path})).bytes));
      assert.equal(await read(path), path);
      assert.equal(await read(path.toLowerCase()), path.toLowerCase());
      await send('remove', {path});
      assert.equal(removed.length, 1);
      assert.ok(removed[0].endsWith('/' + path));
      await send('remove', {path:'replay/../' + game + '_74.rpy'}, false);
      assert.equal(removed.length, 1);
    });
    if (multiplayer) {
      const entered = Promise.withResolvers(), release = Promise.withResolvers();
      const fetch = t.mock.method(globalThis, 'fetch', () => {
        entered.resolve();
        return release.promise;
      });
      const loading = send('resources', {resources: [{path: '/fonts/blocked.bin', url: './blocked.bin'}]});
      await entered.promise;
      postCommand('retired', 'launch', {launchSerial: 17});
      await window.__th11Runtime.stop();
      fetch.mock.restore();
      release.resolve(new Response(Uint8Array.of(1, 2)));
      await loading;
      await settle();
      const retired = replies.at(-1).message;
      assert.equal(retired.request, 'retired');
      assert.equal(retired.ok, false);
      assert.match(retired.error, /superseded/);
    }
    if (game === 'th11') await t.test('a lost startup picture cannot start the loop after initialization', async () => {
      loseDuringStartup = true;
      const rejected = await send('launch', {launchSerial: 18}, false);
      assert.match(rejected.error, /图形环境/);
      assert.equal(loopStarts, 0);
      assert.ok(!events.some(event => event.event === 'first-frame'));
      loseDuringStartup = contextLost = false;
    });
    await send('launch', {launchSerial: 19});
    if (game === 'th11' || game === 'th20') await t.test('first frame requires a live presentation, including old modules', () => {
      const firstFrames = () => events.filter(m => m.event === 'first-frame');
      if (game === 'th11') {
        window.Module.onGameFrame(true, 4, 2, 0);
        assert.equal(firstFrames().length, 0, 'two ticks but no swap');
        contextLost = true;
        window.Module.onGameFrame(true, 4, 1);
        assert.equal(firstFrames().length, 0, 'old module reports a lost frame');
        contextLost = false;
        window.Module.onGameFrame(true, 4, 0, 1);
        window.Module.onGameFrame(true, 4, 1);
      } else {
        window.Module.runtimeFinish(0, 4);
        assert.equal(firstFrames().length, 0, 'no new swap');
        contextLost = true;
        ++stats[5];
        window.Module.runtimeFinish(0, 4);
        assert.equal(firstFrames().length, 0, 'old module increments during loss');
        contextLost = false;
        ++stats[5];
        window.Module.runtimeFinish(0, 4);
        window.Module.runtimeFinish(0, 4);
      }
      assert.equal(firstFrames().length, 1);
      if (multiplayer) assert.equal(firstFrames()[0].launchSerial, 19);
    });
    if (game === 'th08' || game === 'th10' || game === 'th20') checkKeyboardOwnership(globalThis, window, () => actions);
    replies.length = actions.length = 0;
    holdSave = true;
    postCommand('save', 'sync');
    const finish = await saving.promise;
    const keyboard = {code: 'KeyZ', key: 'z'};
    postCommand('window', 'keyboard-clear', {}, {source: {}});
    postCommand('origin', 'keyboard-clear', {}, {origin: 'https://else.invalid'});
    for (const fields of [{game: 'other'}, {epoch: identity.epoch - 1}, {protocol: 'other'}, {command: 1}]) {
      postCommand('wrong', 'keyboard-clear', fields);
    }
    postCommand('retired-read', 'read', {epoch: identity.epoch - 1, path: game + '.cfg'});
    postCommand('down', 'keyboard', {...keyboard, down: true});
    postCommand('up', 'keyboard', {...keyboard, down: false});
    postCommand('clear', 'keyboard-clear');
    if (game === 'th20') {
      contacts.length = 0;
      const contact = (type, id) => postCommand(undefined, 'direct-touch', {type, id, x: .2, y: .4});
      contact('down', 1);
      contact('down', 2);
      postCommand(undefined, 'touch-cancel', {id: 2});
      contact('move', 1);
      assert.deepEqual(contacts, [[0,1], [0,2], [3,2], [1,1]]);
      assert.deepEqual(actions.splice(3), ['touch', 'touch', 'touch', 'touch']);
    }
    postCommand('touch', 'direct-touch', {id: 4, type: 'down', x: .3, y: .4});
    postCommand('controls', 'touch-controls', {controls: {fireEnabled: true}});
    postCommand('cancel', 'touch-cancel');
    postCommand('read', 'read', {path: game + '.cfg'});
    const immediate = ['down', 'up', 'clear'], touch = ['touch', 'controls', 'cancel'];
    const liveTouch = game === 'th11' || game === 'th20';
    if (liveTouch) immediate.push(...touch);
    assert.deepEqual(actions, immediate);
    await settle();
    assert.deepEqual(replies.map(({message}) => message.request), immediate);
    finish(Object.assign(new Error('save failed'), {errno: 17}));
    await settle();
    const delayed = liveTouch ? [] : touch;
    assert.deepEqual(actions, [...immediate, ...delayed, 'read']);
    const ok = request => ({...identity, request, ok: true});
    const expected = [...immediate.map(ok),
      {...identity, request: 'save', ok: false, error: 'Error: save failed', errno: 17},
      ...delayed.map(ok), {...ok('read'), bytes: [1, 7]}];
    assert.deepEqual(replies, expected.map(message => ({message, origin: location.origin})));
    if (game === 'th11' || game === 'th20') await t.test('foreground resume cannot revive expired graphics resources', async () => {
      const foreground = async () => {
        window.dispatchEvent(new Event('pageshow'));
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
      };
      pauses.length = 0;
      await foreground();
      assert.ok(pauses.includes(0), 'normal foreground resumes');
      contextLost = true;
      canvas.dispatchEvent(new Event('webglcontextlost', {cancelable: true}));
      assert.equal(pauses.at(-1), 1);
      contextLost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      pauses.length = 0;
      await foreground();
      assert.ok(!pauses.includes(0), 'restoring a context does not recreate game resources');
    });
  });
}

for (const game of ['th08', 'th10', 'th11']) {
  test('live touch and retirement in ' + game + ' multiplayer shell', () => {
    const runner = resolve(import.meta.dirname, '../../tools/ports/required-tests.mjs');
    const cases = resolve(import.meta.dirname, '..', game, 'shell-touch.mjs');
    execFileSync(process.execPath, ['--experimental-vm-modules', runner, cases], {
      env: {...process.env, NODE_TEST_CONTEXT: undefined}, stdio: 'inherit', windowsHide: true, timeout: 20000,
    });
  });
}

for (const [variant, lostAt] of [
  ['normal', 'none'], ['multiplayer', 'auto-return'], ['multiplayer', 'none'], ['multiplayer', 'manifest'], ['multiplayer', 'connection'],
  ['multiplayer', 'preview'], ['multiplayer', 'return-ok'], ['multiplayer', 'return'], ['multiplayer', 'return-swap'],
]) {
  const multiplayer = variant === 'multiplayer';
  const name = multiplayer ? 'TH17 rechecks the room display across startup and return, loss=' + lostAt
    : 'TH17 ordinary shell keeps editor input and shortcuts outside gameplay';
  test(name, {timeout: 5000}, async t => {
    const {window, parent, location, ready, send, events} = hostedRuntime('th17');
    if (!multiplayer) location.searchParams.delete('runtimeVariant');
    const keys = [];
    location.searchParams.set('managedData', '1');
    let lost = false;
    const canvas = Object.assign(new EventTarget(), {getContext: () => ({isContextLost: () => lost})});
    const document = Object.assign(new EventTarget(), {hidden: false, querySelector: () => canvas});
    parent.__eaglerPrepareManagedRuntimeDataV1 = () => ({buffer: new ArrayBuffer(16)});
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    const operations = [];
    const loseDisplay = () => canvas.dispatchEvent(new Event('webglcontextlost', {cancelable: true}));
    Object.assign(globalThis, {window, document, parent, location,
      ResizeObserver: class { observe() {} },
      fetch: async url => {
        const path = new URL(url, location).pathname;
        if (path === '/resources.json') return Response.json({schema: 'eagler-sdl-resources/1', game: 'th17',
          resources: [{path: '/fonts/cp932.bin', url: './font.bin'}]});
        if (path === '/font.bin') return new Response(new Uint8Array(1));
        assert.equal(path, '/manifest.json');
        entered.resolve();
        await release.promise;
        return Response.json({product: 'th17mp', features: {multiplayer: true}, execution: {sha256: '1'.repeat(64)}});
      },
      makeModule: async ({onGameFrame}) => ({
        onGameFrame, _th17_phase: () => 4, _th17_room_rollback: () => 0,
        _th17_mp_replay_save: () => 1, _th17_save_scores: () => 1,
        IDBFS: {}, FS: {mkdirTree() {}, symlink() {}, mount() {}, writeFile() {}, syncfs(_, done) { done(); }},
        HEAPU8: new Uint8Array(1024), HEAPU32: new Uint32Array(256), _malloc: () => 128, _free() {},
        _th17_music_enabled() {}, _th17_always_hitbox() {}, _th17_touch_options() {}, _th17_render_scale() {},
        _th17_initialize: () => 1, _th17_error: () => 0, _th17_keys_clear() {}, _th17_loop_stop() {}, _th17_loop_pause() {},
        _th17_room_return() { operations.push('return'); return 1; },
        _th17_room_preview() {
          operations.push('present');
          lost = lostAt === 'preview' || (['auto-return', 'return-swap'].includes(lostAt) && operations.includes('return'));
          return !lost;
        },
        _th17_key(_, down) { keys.push(down ? 'down' : 'up'); },
        _th17_room_open: multiplayer ? () => {
          operations.push('connect');
          if (lostAt === 'connection') queueMicrotask(loseDisplay);
          return 1;
        } : undefined,
        _th17_loop_start() { operations.push('start'); },
      }),
    });
    t.mock.method(globalThis, 'setInterval', () => {});
    const [target] = targets({game: 'th17', variant});
    const shell = new URL('../../' + target.directory + '/web/sdl-runtime/shell.mjs?lost=' + lostAt, import.meta.url);
    const hooks = registerHooks({resolve(name, context, next) {
      if (context.parentURL === shell.href) {
        if (name === './th17.mjs') return {url: 'data:text/javascript,export default globalThis.makeModule%3B#' + variant + lostAt, shortCircuit: true};
        if (name === './room-hud-bridge.mjs') return {url: 'data:text/javascript,export function createRoomHudBridge(){}', shortCircuit: true};
        if (['./save-sync.mjs', './webgl-presentation.mjs', './direct-input-bridge.mjs', './local-replay-native.mjs', './spectator-playback.mjs'].includes(name))
          return {url: new URL('../../common/browser/' + name, import.meta.url).href, shortCircuit: true};
      }
      return next(name, context);
    }});
    t.after(() => hooks.deregister());
    await import(shell);
    await ready;
    await send('configure', {music: 'none', options: {}});
    if (lostAt === 'preview') {
      const reply = await send('prepare-room', {}, false);
      assert.match(reply.error, /图形环境/);
      loseDisplay();
      lost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      await send('prepare-room', {}, false);
      await send('launch', {launchSerial: 1}, false);
      assert.deepEqual(operations, ['present']);
      assert.ok(!events.some(e => e.event === 'first-frame'));
      return;
    }
    await send(multiplayer ? 'prepare-room' : 'launch');
    assert.deepEqual(operations.splice(0), multiplayer ? ['present', 'start'] : ['start']);
    if (lostAt === 'none') checkKeyboardOwnership(globalThis, window, () => keys);
    if (!multiplayer) return;
    if (lostAt.startsWith('return')) {
      await send('configure', {music: 'none', options: {replayViewer: true}});
      await send('launch', {launchSerial: 1});
      if (lostAt === 'return') {
        loseDisplay();
        canvas.dispatchEvent(new Event('webglcontextrestored'));
      }
      const reply = await send('return-room', {}, lostAt === 'return-ok');
      if (lostAt === 'return-ok') {
        assert.equal(reply.presented, true);
        assert.deepEqual(operations, ['return', 'present', 'start']);
      } else {
        assert.match(reply.error, /图形环境/);
        assert.deepEqual(operations, lostAt === 'return' ? [] : ['return', 'present']);
      }
      assert.equal(events.filter(e => e.event === 'first-frame').length, 1);
      return;
    }
    await send('configure', {music: 'none', options: {
      netplayMode: 'lan', netplayPlayer: 0, netplayPlayerCount: 2, netplaySeed: 1, netplayDifficulty: 0,
      netplayUrl: 'ws://relay.invalid/?room=th17mp-test&run=1', netplayLoadouts: [{character: 0, shot: 0}, {character: 1, shot: 0}],
    }});
    const launch = send('launch', {launchSerial: 1}, lostAt === 'none' || lostAt === 'auto-return');
    await entered.promise;
    if (lostAt === 'manifest') loseDisplay();
    release.resolve();
    const result = await launch;
    if (lostAt === 'auto-return') {
      window.Module.onGameFrame(true, 1, 1, true);
      await new Promise(setImmediate);
      assert.deepEqual(operations, ['connect', 'start', 'return', 'present']);
      loseDisplay();
      const errors = () => events.filter(e => e.event === 'error').map(e => e.error);
      assert.equal(errors().length, 1);
      assert.match(errors()[0], /图形环境/);
      assert.ok(!events.some(e => e.event === 'room-menu'));
      window.Module.HEAPU8.set(new TextEncoder().encode('other failure\0'));
      window.Module.onGameFrame(false);
      assert.equal(errors()[1], 'other failure');
      return;
    }
    if (lostAt !== 'none') assert.match(result.error, /图形环境/);
    assert.deepEqual(operations, {none: ['connect', 'start'], manifest: [], connection: ['connect']}[lostAt]);
  });
}
