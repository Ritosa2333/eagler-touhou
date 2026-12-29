import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createContext, runInContext, Script} from 'node:vm';
import {fileURLToPath} from 'node:url';

const {transformSync} = createRequire(new URL('../../../launcher/package.json', import.meta.url))('esbuild');
const scripts = new Map();

// Load a complete browser entry. Bootstrap registers its actual input and shell
// callbacks, then waits at the mocked storage boundary until a scenario takes over.
export function browserScript(entry, file) {
  const script = new URL('site/' + file, entry);
  if (!scripts.has(script.href)) {
    const {code} = transformSync(readFileSync(script, 'utf8'), {
      format: 'cjs', define: {'import.meta.url': JSON.stringify(script.href)},
    });
    scripts.set(script.href, new Script(code, {filename: fileURLToPath(script)}));
  }
  return scripts.get(script.href);
}

export function application(entry, state, file = 'game.mjs') {
  const script = new URL('site/' + file, entry);
  const canvas = {addEventListener() {}};
  const document = state.document ?? {getElementById: () => canvas, querySelector: () => canvas, addEventListener() {}};
  document.documentElement ??= {dataset: {}};
  const window = {location: new URL('https://game.test/?runtimeEpoch=1'), addEventListener() {}, ...state.window};
  const load = createRequire(script);
  const {ManagedInput} = load('../src/managed-input.mjs');
  if (state.readJSON || state.hud) {
    const core = state.core ??= {};
    const heap = core.HEAPU8 ??= new Uint8Array(4096);
    if (state.hud) {
      core._th12_hud = () => { new Float32Array(heap.buffer).set(state.hud()); return 0; };
      core._th12_hud_size = () => state.hud().length;
    }
    if (state.readJSON) {
      for (const name of ['stage_flow', 'spell', 'message']) {
        const bytes = () => new TextEncoder().encode(JSON.stringify(state.readJSON(name)));
        core['_th12_' + name] = () => { heap.set(bytes(), 128); return 128; };
        core['_th12_' + name + '_size'] = () => bytes().length;
      }
    }
  }
  let shell;
  const mocks = {
    RuntimeAssets: class {constructor() { return Object.assign(state.assets ?? {}, {managed: true}); }},
    ...(state.meter && {createFrameRateMeter: () => state.meter}),
    ...(state.gameMeter && {createPresentationFrameRateMeter: () => state.gameMeter}),
    ManagedInput: class extends ManagedInput { constructor() { super(window); } },
    openStore: () => new Promise(() => {}),
    installManagedShell(handlers) { shell = handlers; return () => {}; },
    ...state,
  };
  const context = createContext({
    URL, TextEncoder, TextDecoder, performance, console, navigator: {getGamepads: () => []},
    ...state, document, window,
    require(specifier) {
      if (specifier.startsWith('./runtime/')) return {};
      const name = specifier.startsWith('/') ? '..' + specifier : specifier;
      return new Proxy({}, {get: (_, key) => key in mocks ? mocks[key] : load(name)[key]});
    },
  });
  browserScript(entry, file).runInContext(context);
  context.scenario = state;
  for (const key of Object.keys(state)) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(key) || ['document', 'window'].includes(key)) continue;
    // A let binding can change during a frame. Keep callers observing that binding.
    const current = runInContext(key, context);
    try {
      runInContext(key + ' = scenario.' + key, context);
      Object.defineProperty(state, key, {
        get: () => runInContext(key, context),
        set(value) { context.nextValue = value; runInContext(key + ' = nextValue', context); },
      });
    } catch (error) {
      if (!/constant variable/.test(error.message)) throw error;
      if (state[key] === current || ['keyDown', 'readJSON', 'hud'].includes(key)) continue;
      if (state[key] instanceof Set) for (const item of state[key]) current.add(item);
      else if (current && typeof current === 'object') Object.assign(current, state[key]);
      state[key] = current;
    }
  }
  if (state.keyDown && !state.keys) runInContext('keys.has = scenario.keyDown', context);
  return {shell, run: expression => runInContext(expression, context)};
}
