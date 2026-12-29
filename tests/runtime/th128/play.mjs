import {Thprac128Settings} from '../../../ports/th128/site/runtime/thprac128-tools.mjs';
import {environment, Surface} from '../../input/th128/surface.mjs';
import {loadPage} from './page-module.mjs';

export async function bootPlay({worldMode = true, capability = true, practiceMenu, launcherContext = null,
    expose = [], replace = {}, globals = {}, modules = {}, controls = true} = {}) {
  const env = environment();
  const {window, document, canvas, container} = env;
  const receipts = [], menus = [], pause = [], frames = [];
  const nodes = new Map([['#game', canvas], ['#gameViewport', canvas], ['.screen', container]]);
  const ready = Promise.withResolvers();
  document.querySelector = selector => {
    if (!nodes.has(selector)) {
      const node = new Surface();
      node.hidden = true;
      node.replaceChildren = (...children) => { node.children = children; };
      nodes.set(selector, node);
    }
    return nodes.get(selector);
  };
  document.querySelectorAll = () => [];
  document.readyState = 'loading';
  document.body = new Surface();
  window.location = new URL('https://game.example/play.html');
  const field = document.querySelector('#error');
  Object.defineProperty(field, 'textContent', {set(message) { ready.reject(new Error(message)); }});
  const location = window.location;
  const page = {
    globals: {window, document, location, HTMLInputElement: class {}, HTMLSelectElement: class {},
      requestAnimationFrame: callback => frames.push(callback), ...globals},
    modules: {'./runtime/thprac128-tools.mjs': {Thprac128Settings: class extends Thprac128Settings {
      constructor() { super({getItem: () => null}); }
    }}, './runtime/page-launch-context.mjs': {getPageLaunchContext: () => launcherContext}, ...modules},
    observe: ready.resolve,
    expose: ['waitForBackgroundAudio', 'loseFocus', ...expose],
    replace: {
      ...(practiceMenu === undefined ? {} : {practiceMenu}),
      ...(controls ? {
        handleNativeTitleKey: code => menus.push(['native', code]),
        handleMenuKey: code => menus.push(['menu', code]),
        unlockMenuAudio() {},
        openPauseMenu() {
          pause.push('pause');
          menu.pauseOpen = state.paused = true;
          state.nativePause = {keyUp: code => pause.push(['up', code]), releaseKeys() {},
            async suspend() {}, canStepPresentation: () => false};
        },
      } : {}),
      ...replace,
    },
  };
  await loadPage('play.mjs', page);
  await ready.promise;
  const bindings = page.inspect();
  const {state, menu} = bindings;
  const module = {
    _th128_world_input(...args) { receipts.push(args); return 1; },
    _th128_world_flow_capabilities: () => JSON.stringify({perfectFreezeNormalEmptyLasers: capability}),
    UTF8ToString: value => value,
  };
  Object.assign(state, {worldMode, shotMode: true, active: true, paused: false, action: 1, stageSelection: {stage: {id: 1}}, module});
  Object.assign(menu, {launchId: 1, audioUnlocked: true});
  const input = state.webInput;
  if (!launcherContext) input.configureTouch({touchEnabled: true, touchFocusMode: 'hold-button'});
  input.touchControls({fireEnabled: false});
  const ids = {shot:'touchFunction', freeze:'touchBomb', focus:'touchFocus', pause:'touchEscape', back:'touchBomb'};
  const button = action => input.layer && env.find(input.layer, 'id', ids[action]);
  return {...env, ...bindings, input, button, pad: input.layer && env.find(input.layer,'id','touchDirectSurface'),
    frames, menus, receipts, pause};
}
