import {game} from './main.js?v=20261207tracking41';
import {createBrowserKeyboard} from './shared/directory-keyboard.mjs';
import {createDirectInputBridge} from './shared/direct-input-bridge.mjs';
import {createLocalReplay} from './shared/local-replay.mjs';

const protocol = 'eagler-touhou/1', id = 'th143', query = new URLSearchParams(location.search);
const epoch = Number(query.get('runtimeEpoch')), validEpoch = Number.isSafeInteger(epoch) && epoch > 0;
const emit = (event, fields = {}) => parent.postMessage({protocol, game: id, epoch, event, ...fields}, location.origin);
const fail = error => {document.querySelector('#error').textContent = error?.message || String(error); emit('error', {message: error?.message || String(error)}); console.error(error);};
let launched = false, configured = false, dataUrl, configuredOptions = {}, music = 'none';
const urls = new Map();
const clear = () => {keyboard.clear(); game.clearInput();};
const keyboard = createBrowserKeyboard({
  hostContext: {protocol, game: id, epoch, origin: location.origin, ready: () => launched && !document.hidden, reset: clear},
  send: (code, down) => game.key(code, down), onClear: () => game.clearInput(),
});
const replay = createLocalReplay({
  inspect: path => game.inspectReplay(path), open: path => game.openReplay(path),
  step: present => game.stepReplay(present), present: () => game.presentReplay(), deferPresentation: () => true,
  state: () => game.replayState(), stopLoop: () => game.stopLoop(),
  audioState: state => game.audioState(state), onState: playback => emit('runtime-info', {playback}), onError: fail,
});

async function resources(list = []) {
  if (!Array.isArray(list) || list.length > 128) throw Error('Invalid resource list');
  for (const entry of list) {
    if (!/^\/(?:msgothic\.ttc|unifont\.otf|music\/[a-z0-9_]+\.ogg)$/.test(entry.path)) throw Error('Invalid TH143 resource path');
    const source = new URL(entry.url, location.href);
    if (source.origin !== location.origin || !['http:', 'https:', 'blob:'].includes(source.protocol)) throw Error('Resource must be same-origin');
    const response = await fetch(source); if (!response.ok) throw Error(`Resource HTTP ${response.status}: ${entry.path}`);
    const bytes = await response.arrayBuffer(), expected = entry.bytes ?? entry.size;
    if (bytes.byteLength > 64 * 1024 * 1024 || (expected != null && bytes.byteLength !== Number(expected))) throw Error('Resource size mismatch: ' + entry.path);
    const old = urls.get(entry.path), url = URL.createObjectURL(new Blob([bytes])); urls.set(entry.path, url); if (old) URL.revokeObjectURL(old);
    if (entry.path.startsWith('/music/')) game.audio.install(entry.path, url);
    else {
      if(entry.path==='/unifont.otf')game.installPracticeFont(new Uint8Array(bytes));
      const font = new FontFace(entry.path === '/msgothic.ttc' ? 'MS Gothic' : 'Eagler Unicode', bytes);
      await font.load(); document.fonts.add(font);
    }
    emit('transfer', {mode: entry.path.startsWith('/music/') ? 'ogg' : 'runtime', loaded: bytes.byteLength, total: bytes.byteLength, path: entry.path});
  }
}
async function launch() {
  if (launched) return;
  if (!configured) throw Error('Runtime has not been configured');
  if (query.get('managedData') !== '1' || typeof parent.__eaglerPrepareManagedRuntimeDataV1 !== 'function') throw Error('请从启动器开始游戏');
  const result = await parent.__eaglerPrepareManagedRuntimeDataV1({game: id, generation: query.get('gameGeneration'), epoch});
  const bytes = new Uint8Array(result.buffer);
  if (bytes.length < 16 || bytes.length > 128 * 1024 * 1024) throw Error('Invalid th143.dat size');
  dataUrl = URL.createObjectURL(new Blob([bytes]));
  game.configure(configuredOptions, emit, music); await game.launch(dataUrl); launched = true;
  game.canvas.focus({preventScroll: true}); void game.audio.unlock();
}
async function command(message) {
  switch (message.command) {
    case 'configure':
      if (launched) throw Error('Cannot configure a running game');
      if (!['ogg', 'none'].includes(message.music)) throw Error('TH143 requires OGG or no music');
      configuredOptions = {...message.options}; music = message.music;
      await resources(message.sharedResources); await resources(message.runtimeResources); await resources(message.resources);
      configured = true; return {};
    case 'resources': await resources(message.resources); return {};
    case 'launch': await launch(); return {};
    case 'keyboard': if (launched && !document.hidden) keyboard.event(message, !!message.down, 'hosted'); return {};
    case 'keyboard-clear': clear(); return {};
    case 'touch-cancel': game.cancelTouch(message.id); return {};
    case 'touch-controls': game.controls(message); return {};
    case 'direct-touch': game.directTouch?.(message); return {};
    case 'thprac-mouse': game.mouse(message); return {};
    case 'playback': if (message.action !== 'inspect' && (!launched || !configuredOptions.replayViewer)) throw Error('请先打开录像播放器'); return replay.command(message);
    case 'sync': await game.sync(); return {};
    case 'list': return {files: await game.list()};
    case 'read': return {bytes: Array.from(await game.read(message.path))};
    case 'write':
      if (!Array.isArray(message.bytes) || message.bytes.length > 16 * 1024 * 1024 || message.bytes.some(b => !Number.isInteger(b) || b < 0 || b > 255)) throw Error('Invalid file bytes');
      await game.write(message.path, new Uint8Array(message.bytes)); return {};
    case 'remove': await game.remove(message.path); return {};
    default: throw Error('Unsupported runtime command: ' + message.command);
  }
}
const initialized = game.initializeFiles(); let queue = Promise.resolve();
async function dispatch(message) {
  try {
    await initialized; const result = await command(message);
    if (typeof message.request === 'string') parent.postMessage({protocol, game: id, epoch, request: message.request, ok: true, ...result}, location.origin);
  } catch (error) {
    if (typeof message.request === 'string') parent.postMessage({protocol, game: id, epoch, request: message.request, ok: false, error: String(error), ...(Number.isInteger(error?.errno) ? {errno: error.errno} : {})}, location.origin);
    else fail(error);
  }
}
addEventListener('message', event => {
  const m = event.data;
  if (!validEpoch || event.source !== parent || event.origin !== location.origin || m?.protocol !== protocol || m.game !== id || m.epoch !== epoch) return;
  if (['keyboard', 'keyboard-clear', 'touch-cancel', 'touch-controls', 'direct-touch', 'thprac-mouse'].includes(m.command)) void dispatch(m);
  else queue = queue.then(() => dispatch(m)).catch(fail);
});
if (validEpoch) globalThis.__eaglerDirectInputBridge = createDirectInputBridge({protocol, game: id, epoch, origin: location.origin, ready: () => launched && !document.hidden,
  dispatch(message) {void command(message).catch(fail); return true;},
});
for (const [name, down] of [['keydown', true], ['keyup', false]]) addEventListener(name, event => {
  if (!launched) return;
  if (keyboard.mapped()) {keyboard.mapNative(event, down); event.preventDefault();}
  else if (keyboard.event(event, down)) event.preventDefault();
});
addEventListener('blur', clear);
document.addEventListener('visibilitychange', () => {clear(); if (document.hidden) {void game.sync(); void game.audio.context?.suspend();} else if (launched && !replay.active) void game.audio.unlock();});
addEventListener('pagehide', () => {clear(); replay.close(); void game.sync(); game.audio.stop(); for (const url of urls.values()) URL.revokeObjectURL(url); if (dataUrl) URL.revokeObjectURL(dataUrl);});
game.canvas.addEventListener('pointerdown', () => {game.canvas.focus(); void game.audio.unlock();});
for(const [name,type] of [['pointerdown','down'],['pointermove','move'],['pointerup','up'],['pointercancel','cancel']])game.canvas.addEventListener(name,event=>{
  if(!launched||!configuredOptions.touchEnabled||event.pointerType==='mouse')return;
  event.preventDefault();if(type==='down')game.canvas.setPointerCapture(event.pointerId);
  game.directTouch({type,id:event.pointerId,x:event.clientX/innerWidth,y:event.clientY/innerHeight});
});
initialized.then(() => {if (validEpoch) emit('ready'); else fail(Error('请从 eagler-touhou 启动此运行时'));}).catch(fail);
