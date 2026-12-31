const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');
const {hostedRuntime} = require('../runtime/hosted-runtime.mjs');

const lan = {
  netplayMode: 'lan', netplayUrl: 'ws://localhost', netplayPlayer: 0, netplayPlayerCount: 2,
  netplayDifficulty: 1, netplaySeed: 19005,
  netplayLoadouts: [{character: 0, shot: 0}, {character: 1, shot: 1}],
};

// Exercise the entire inline Runtime using its normal configure/launch inbox.
function runtimeShell(game, {coarse = false} = {}) {
  const {window, location, parent, send, events} = hostedRuntime(game);
  location.searchParams.set('hosted', '1');
  const canvas = Object.assign(new EventTarget(), {
    focus() {},
    getBoundingClientRect: () => ({left: 80, top: 60, width: 640, height: 480}),
    getContext: () => ({scale() {}, drawImage() {}, fillText() {}, getImageData: () => ({data: Uint8Array.of(0)})}),
    toBlob: done => done(new Blob([Uint8Array.of(0)])),
  });
  const context = {
    URL, URLSearchParams, console, location, parent, fetch, performance, setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval() {},
    Blob, Image: class {async decode() {}}, navigator: {}, innerWidth: 800, innerHeight: 600,
    matchMedia: () => ({matches: coarse}),
    addEventListener: window.addEventListener.bind(window),
    document: Object.assign(new EventTarget(), {
      getElementById: id => id === 'canvas' ? canvas : {}, createElement: () => canvas,
    }),
    FS: {writeFile() {}},
  };
  context.window = context;
  const filename = resolve(__dirname, '../../ports', game, 'resources/shell.html');
  const html = readFileSync(filename, 'utf8');
  vm.runInNewContext(html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i)[1], context, {filename});
  const {Module} = context;
  Object.assign(Module, {eaglerBuiltAt: '2026-12-01T00:00:00Z', callMain() {}});
  Module.onRuntimeInitialized();
  const configure = (options, expected = true) =>
    send('configure', {music: 'none', resources: [], sharedResources: [], options}, expected);
  const dispatch = data => window.dispatchEvent(Object.assign(new Event('message'),
    {source: parent, origin: location.origin, data}));
  return {context, window, Module, send, configure, dispatch, events};
}

async function keyboard(game) {
  const {context, window, Module, configure, send} = runtimeShell(game);
  await configure({});
  await send('launch');
  const key = type => (code, fields) => window.dispatchEvent(Object.assign(
    new Event(type, {cancelable: true}),
    {code, key: 'Shift', keyCode: 16, location: 0, altKey: false, metaKey: false, repeat: false}, fields,
  ));
  return {controls: Module.eaglerControls, context, down: key('keydown'), up: key('keyup'),
    clear: () => window.dispatchEvent(new Event('blur'))};
}

module.exports = {runtimeShell, keyboard, lan};
