import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root, targets} from '../../tools/ports/inputs.mjs';
import {hostedRuntime} from '../runtime/hosted-runtime.mjs';

let serial = 0;

export async function loadRuntime(t, {
  variant = 'normal', core = {}, storage, managedData,
  fetch = async () => ({ok: false}),
} = {}) {
  const [target] = targets({game: 'th13', variant});
  const shell = pathToFileURL(resolve(root, target.directory, 'web/sdl-runtime/shell.mjs'));
  shell.searchParams.set('session', ++serial);
  const host = hostedRuntime('th13');
  const {window, parent, location} = host;
  if (variant === 'normal') location.searchParams.delete('runtimeVariant');
  if (managedData) {
    location.searchParams.set('managedData', '1');
    location.searchParams.set('gameGeneration', 'installed-generation');
    parent.__eaglerPrepareManagedRuntimeDataV1 = managedData;
  }
  const webgl = {isContextLost: () => false};
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({left: 100, top: 40, width: 640, height: 480}),
    getContext: type => type === 'webgl2' ? webgl
      : {scale() {}, fillText() {}, getImageData: () => ({data: new Uint8Array()})},
    setPointerCapture() {},
  });
  const document = Object.assign(new EventTarget(), {
    hidden: false, querySelector: () => canvas, createElement: () => canvas, getElementById: () => null,
  });
  const game = {
    FS: {mkdirTree() {}, writeFile() {}, analyzePath: () => ({exists: false})},
    _th13_prepare_loading: () => 1, _th13_initialize: () => 1, _th13_draw_startup: () => 1,
    _th13_render_scale() {}, _th13_music_enabled() {}, _th13_always_hitbox() {},
    _th13_touch_options() {}, _th13_loop_start() {}, _th13_loop_pause() {}, _th13_phase: () => 1,
    ...core,
  };
  window.createModule = options => Object.assign(game, options);
  Object.assign(globalThis, {
    window, parent, location, document, fetch, visualViewport: null,
    addEventListener: window.addEventListener.bind(window), requestAnimationFrame: queueMicrotask,
    screen: {width: 1000, height: 800}, innerWidth: 1000, innerHeight: 800, matchMedia: () => ({matches: false}),
  });
  if (storage) Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: storage});
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 1000));
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL === shell.href && name === './webgl-presentation.mjs') {
        return {url: new URL('../../common/browser/webgl-presentation.mjs', import.meta.url).href, shortCircuit: true};
      }
      if (context.parentURL === shell.href && name === './th13-sdl.mjs') {
        return {url: 'data:text/javascript,export default options=>window.createModule(options)', shortCircuit: true};
      }
      return next(name, context);
    },
    load(url, context, next) {
      const result = next(url, context);
      if (url !== shell.href || !managedData) return result;
      // The page rethrows a rejected resource load after reporting it to the launcher.
      return {...result, source: Buffer.from(result.source).toString('utf8') + '\nawait initialized;\n'};
    },
  });
  try {
    await Promise.all([import(shell), host.ready]);
  } finally {
    hooks.deregister();
  }
  return {...host, core: game, canvas, document, webgl};
}
