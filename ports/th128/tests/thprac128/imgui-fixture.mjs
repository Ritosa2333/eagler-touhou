import {mountThprac128Menu} from '../../site/runtime/thprac128-menu.mjs';

export function widgets(changes = {}) {
  const fields = new Map();
  let enabled = true;
  const put = (name, value, options) => {
    fields.set(name.split('###')[0], {value, options, enabled});
    const key = name.split('###')[0];
    return enabled && Object.hasOwn(changes, key) ? changes[key] : value;
  };
  return {fields, window: (_title, _panel, _locale, _bounds, render) => render(),
    enabled(value, render) { const previous = enabled; enabled = enabled && value; try { render(); } finally { enabled = previous; } },
    trackerRow: put, separator() {}, hotkey: put,
    focus() {}, sameLine() {}, expand() {}, advancedExpanded: () => false, informationExpanded: () => false,
    text: text => fields.set(text, {value: text, enabled}),
    heading: (name, open = false) => put(name, open),
    button: name => put(name, false), checkbox: put,
    practice(origin, difficulty, mode, focus, route) {
      fields.set('native', {origin, difficulty, mode, focus, route});
      return {origin: changes.origin ?? origin, difficulty: changes.difficulty ?? difficulty,
        params: {stage: origin * 5, mode, ...changes.params}};
    },
    tools(mask) { return put('tools', mask); },
    info(misses, bombs) { fields.set('counters', [misses, bombs]); },
    combo: (name, value, choices) => put(name, choices.some(x => x.value === value) ? value : choices[0]?.value ?? value, choices),
    number: (name, value, low, high, step, options) => put(name, value, {low, high, step, ...options}),
    input: put, busy: () => false,
  };
}

export function practiceFixture(options = {}) {
  const launches = [], routes = [], keys = [], events = [];
  const availability = {ready: true, busy: false, inRun: false, practiceSession: null};
  const context = {
    settings: {enabled: true, locale: 'en'}, getAvailability: () => availability,
    onFocusGame: () => events.push('focus'), onOpen: () => events.push('open'),
    onVisibilityChange: visible => events.push(visible), onCancel: () => events.push('cancel'),
    onRouteChange: route => routes.push(route), onRouteKey: key => keys.push(key),
    launch: async (session, owner) => {
      launches.push({session, owner});
      return {stageId: session.params.stage + 1, difficulty: session.difficulty, session, nativeTainted: true, normalModeClear: false};
    }, ...options,
  };
  const menu = mountThprac128Menu(context);
  return {menu, launches, routes, keys, events, availability, render(changes) {
    const ui = widgets(changes);
    menu.render(ui);
    return ui.fields;
  }};
}

export const flush = () => new Promise(resolve => setImmediate(resolve));
export const key = code => ({code, preventDefault() { this.defaultPrevented = true; }});
