import assert from 'node:assert/strict';
import {browserScript} from './helpers/application.mjs';
import {setImmediate as settle} from 'node:timers/promises';
import {createContext, runInContext} from 'node:vm';
import {checkouts} from './checkouts.mjs';

// Exercise the real bootstrap, managed message queue and input handlers. Only
// browser IO, downloaded data and the native host are replaced by test doubles.
for (const {entry, variant, check} of checkouts) {
  const {readSdlHostState} = await import(new URL('src/sdl-host-state.mjs', entry));
  const {ManagedInput, keyboardCode} = await import(new URL('src/managed-input.mjs', entry));
  const {TouchInput} = await import(new URL('src/touch-input.mjs', entry));
  const {installManagedShell} = await import(new URL('src/managed-shell.mjs', entry));
  const {sdlPointerPosition} = await import(new URL('src/sdl-input.mjs', entry));
  async function fixture(rect = {left: 0, top: 0, width: 640, height: 480}, width = 640, height = 480) {
    const handlers = new Map(), events = [], audio = [], keys = [], controls = [], pointers = [], saves = [];
    const pressed = [], clears = [];
    const files = new Map([['/game/music/th12_01.ogg', Uint8Array.of(1)]]);
    const snapshot = {kind: 'game', scene: 'playing', instance: 1, ready: true, x: 0, y: 8192, track: 'th12_01'};
    const canvas = {addEventListener() {}, getBoundingClientRect: () => rect}, notice = {textContent: ''};
    let refreshes = 0;
    const core = {
      FS: {analyzePath: path => ({exists: files.has(path)}), unlink: path => files.delete(path),
        writeFile: (path, bytes) => files.set(path, bytes), readdir: () => []},
      _th12_host_key: (...args) => keys.push(args), _th12_host_clear: n => clears.push(n), _th12_host_pressed: n => pressed.push(n),
      _th12_host_controls: (...args) => controls.push(args),
      _th12_host_pointer(...args) { pointers.push(args); return 0; },
      _th12_host_audio: value => audio.push(value),
      _th12_host_flush: () => saves.push({key: keys.at(-1), controls: controls.at(-1), audio: audio.at(-1)}),
      _th12_host_state: () => 1, UTF8ToString: () => JSON.stringify(snapshot), _th12_host_refresh_music: () => refreshes++,
    };
    const context = createContext({
      readSdlHostState, installManagedShell, sdlPointerPosition, keyboardCode, TouchInput,
      URL, TextEncoder, Uint8Array, console, performance: {now: () => 100}, innerWidth: width, innerHeight: height,
      document: {hidden: false, documentElement: {dataset: {}},
        querySelector: id => id === '#notice' ? notice : canvas, addEventListener() {}},
      location: new URL('https://game.test/runtime/th12.html?runtimeEpoch=1'),
      addEventListener: (type, callback) => handlers.set(type, callback),
      parent: {postMessage: event => events.push(event)},
      RuntimeAssets: class {
        managed = true;
        music = new Map();
        async prepare() {}
        async install(items) {
          for (const {path} of items) if (path.startsWith('/music/'))
            this.music.set(path, {arrayBuffer: async () => Uint8Array.of(7, 8).buffer});
        }
        async fetch() { return {ok: true, arrayBuffer: async () => Uint8Array.of(7, 8).buffer}; }
      },
      ManagedInput: class extends ManagedInput { constructor() { super(context); } },
      openStore: async () => ({async sync() {}}),
      testCore: core,
    });
    context.window = context;
    context.require = () => context;
    await browserScript(entry, 'game-sdl.mjs').runInContext(context);
    await settle();
    assert.equal(events.at(-1)?.event, 'ready');
    const host = runInContext(`
      core=testCore; nativeStarted=true; launched=true;
      ({frame,beforeFrame,touch,nativeError,installResources,failure:()=>lastFailure})`, context);
    host.frame();
    async function send(command, fields) {
      const request = String(events.length);
      const data = {protocol: 'eagler-touhou/1', game: 'th12', epoch: 1, request, command, ...fields};
      handlers.get('message')({source: context.parent, origin: context.location.origin, data});
      await settle();
      const reply = events.find(event => event.request === request);
      assert.equal(reply?.ok, true, reply?.error ?? command);
    }
    return {host, send, context, handlers, events, audio, keys, controls, pointers, files, saves, notice, snapshot, pressed, clears,
      refreshes: () => refreshes};
  }

  check('portrait hosted drag reaches SDL in fitted canvas coordinates', async () => {
    const f = await fixture({left: 0, top: 250, width: 400, height: 300}, 400, 800);
    await f.send('direct-touch', {type: 'down', id: 7, x: .5, y: .5});
    await f.send('direct-touch', {type: 'move', id: 7, x: .5, y: .375});
    assert.deepEqual(f.pointers, [[0, 7, 320, 240, 0], [1, 7, 320, 80, 0]]);
  });

  if (variant === 'multiplayer') check('the wait prompt still owns its touch while chat is offline', async () => {
    const f = await fixture();
    runInContext('roomHud={active:false}', f.context);
    const gestures = [];
    f.context.testCore._eagler_room_hud_touch = (type, id, x, y) => {
      gestures.push([type, id, x, y]);
      return id === 7;
    };
    for (const type of ['down', 'up']) await f.send('direct-touch', {type, id: 7, x: .75, y: .125});
    assert.deepEqual(gestures, [[0, 7, .75, .125], [2, 7, .75, .125]]);
    assert.deepEqual(f.pointers, []);
    await f.send('direct-touch', {type: 'down', id: 8, x: .5, y: .5});
    assert.deepEqual(f.pointers, [[0, 8, 320, 240, 0]]);
  });

  const direct = (f, type, id, x = 320, y = 240) => f.send('direct-touch', {type, id, x: x / 640, y: y / 480});

  check('cancelling a second finger preserves the drag and cannot prime a double-tap Bomb', async () => {
    const f = await fixture(), main = -1000000, second = -1000001;
    f.host.touch.configure({touchEnabled: true, doubleTapBombEnabled: true});
    await direct(f, 'down', main);
    await direct(f, 'down', second, 400);
    f.host.beforeFrame();
    assert.deepEqual(f.controls.at(-1), [8, 2, 0, 8192]);
    await f.send('touch-cancel', {id: second});
    await direct(f, 'up', second, 400);
    await direct(f, 'move', main, 340);
    f.host.beforeFrame();
    assert.deepEqual(f.controls.at(-1), [0, 2, 3840, 8192]);
    assert.deepEqual(f.clears, []);
    await direct(f, 'down', second, 400);
    f.host.beforeFrame();
    assert.equal(f.pressed.at(-1), 0);
    await direct(f, 'up', second, 400);
    await direct(f, 'down', second, 400);
    f.host.beforeFrame();
    assert.equal(f.pressed.at(-1), 2);
    await f.send('touch-cancel', {id: main});
    assert.deepEqual([...f.host.touch.points.keys()], [second]);
    await f.send('touch-cancel');
    assert.equal(f.host.touch.points.size, 0);
    assert.deepEqual(f.clears, [1]);
    assert.deepEqual(f.controls.at(-1), [0, 0, 0, 0]);
  });

  check('interrupted menu gesture cannot confirm or back out on a late release', async () => {
    const f = await fixture();
    f.snapshot.kind = 'menu';
    f.host.frame();
    f.host.touch.configure({touchEnabled: true});
    await direct(f, 'down', -7);
    await direct(f, 'down', -8);
    await f.send('touch-cancel', {id: -7});
    assert.deepEqual([...f.host.touch.points.keys()], [-8]);
    await direct(f, 'up', -7);
    await direct(f, 'up', -8);
    f.host.beforeFrame();
    assert.equal(f.pressed.at(-1), 0);
    await direct(f, 'down', -7);
    await direct(f, 'up', -7);
    f.host.beforeFrame();
    assert.equal(f.pressed.at(-1), 1);
  });

  check('cancellation drops only the matching deferred practice panel contact', async () => {
    const f = await fixture();
    f.host.touch.configure({touchEnabled: true});
    f.context.testCore._th12_host_pointer = (type, id) => {
      f.pointers.push([type, id]);
      return type === 0 ? 2 : type === 1 ? 3 : 1;
    };
    await direct(f, 'down', -7);
    await direct(f, 'down', -8);
    await f.send('touch-cancel', {id: -7});
    assert.deepEqual(f.pointers.at(-1), [3, -7]);
    await direct(f, 'move', -7, 340);
    await direct(f, 'move', -8, 340);
    assert.deepEqual([...f.host.touch.points.keys()], [-8]);
  });

  if (variant === 'multiplayer') check('cancel reaches the room prompt and a game drag even when the prompt absorbs input', async () => {
    const f = await fixture(), gestures = [];
    f.host.touch.configure({touchEnabled: true});
    await direct(f, 'down', -1);
    f.context.testCore._eagler_room_hud_touch = (type, id) => { gestures.push([type, id]); return true; };
    f.context.testCore._eagler_room_hud_cancel_touch = () => gestures.push('all');
    await direct(f, 'down', -2, 400, 264);
    await f.send('touch-cancel', {id: -1});
    assert.equal(f.host.touch.points.size, 0);
    await f.send('touch-cancel', {id: -2});
    assert.deepEqual(gestures, [[0, -2], [3, -1], [3, -2]]);
    await f.send('touch-cancel');
    assert.equal(gestures.at(-1), 'all');
  });

  check('THPrac mouse uses CSS pixels while hosted touch follows the viewport', async () => {
    const f = await fixture({left: 80, top: 100, width: 800, height: 600}, 960, 800);
    await f.send('thprac-mouse', {type: 'down', id: 2, x: 120, y: 150});
    assert.deepEqual(f.pointers, [[0, 2, 32, 40, 1]]);
    const full = await fixture();
    await full.send('direct-touch', {type: 'down', id: 3, x: .5, y: .5});
    assert.deepEqual(full.pointers, [[0, 3, 320, 240, 0]]);
  });

  check('pagehide releases keyboard and held touch before saving, pageshow permits fresh input', async () => {
    const f = await fixture();
    await f.send('keyboard', {code: 'ArrowRight', down: true});
    f.host.touch.configure({touchEnabled: true});
    await f.send('direct-touch', {type: 'down', id: 1, x: 100 / 640, y: 100 / 480});
    assert.deepEqual(f.keys.at(-1), [39, 1]);
    assert.equal(f.host.touch.points.size, 1);
    f.handlers.get('pagehide')();
    // A hidden tab may never get another animation frame.
    assert.deepEqual(f.keys.at(-1), [39, 0]);
    assert.equal(f.host.touch.points.size, 0);
    assert.deepEqual(f.controls.at(-1), [0, 0, 0, 0]);
    assert.equal(f.audio.at(-1), 1);
    await settle();
    assert.deepEqual(f.saves, [{key: [39, 0], controls: [0, 0, 0, 0], audio: 1}]);
    f.handlers.get('pageshow')();
    assert.equal(f.audio.at(-1), 0);
    f.host.beforeFrame();
    assert.deepEqual(f.controls.at(-1), [0, 0, 0, 0]);
    await f.send('keyboard', {code: 'ArrowRight', down: true});
    assert.deepEqual(f.keys.at(-1), [39, 1]);
    await f.send('keyboard', {code: 'KeyQ', down: true});
    assert.deepEqual(f.keys.at(-1), [81, 1]);
    await f.send('keyboard', {code: 'KeyQ', down: false});
    assert.deepEqual(f.keys.at(-1), [81, 0]);
    f.context.document.hidden = true;
    f.handlers.get('pageshow')();
    assert.equal(f.audio.length, 2);
  });

  check('native music errors are recoverable and retry only after replacing the failed resource', async () => {
    const f = await fixture(), path = '/game/music/th12_01.ogg';
    f.host.frame();
    for (let n = 0; n < 2; n++) f.host.nativeError('cannot decode music resource', 'audio-resource', 'th12_01');
    assert.equal(f.events.filter(event => event.event === 'error').length, 1);
    assert.equal(f.events.at(-1).code, 'audio-resource');
    assert.equal(f.host.failure(), '');
    assert.match(f.notice.textContent, /th12_01/);
    await f.host.installResources([{path: '/unifont.otf'}]);
    assert.deepEqual([...f.files.get(path)], [1]);
    assert.equal(f.refreshes(), 0);
    await f.host.installResources([{path: '/music/th12_01.ogg'}]);
    assert.deepEqual([...f.files.get(path)], [7, 8]);
    f.host.frame();
    await settle();
    assert.deepEqual([...f.files.get(path)], [7, 8]);
    assert.equal(f.refreshes(), 1);
    assert.equal(f.notice.textContent, '');
    f.host.nativeError('another failed replacement', 'audio-resource', 'th12_01');
    assert.equal(f.events.filter(event => event.event === 'error').length, 2);
    f.host.nativeError('terminal failure');
    assert.equal(f.host.failure(), 'terminal failure');
  });
}
