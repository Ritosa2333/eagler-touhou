const products = new Set(['th13', 'th15', 'th16', 'th17']);
const path = 'v1/me/solo-broadcast';
const defaults = {waitingForRun:false, position:0, received:0, stage:0, current:null, paused:false, finished:false, buffering:false, followingLive:true, rate:1};

// This module never drives the publisher's game. Only an opted-in session
// allocates a socket and periodically reads completed native recording entries.
function publish({core}, socket, update) {
  core._eagler_stream_reset();
  let active = false, received = 0;
  // An existing recording may contain inputs from before the user opted in.
  let waitingForRun = core._eagler_stream_read() > 2;
  update({waitingForRun});
  function poll() {
    if (socket.readyState !== 1 || socket.bufferedAmount > 65536) return;
    for (let i = 0; i < 4; ++i) {
      const p = core._eagler_stream_read();
      if (p === 0) break;
      if (p < 0) return socket.close(4001, 'recording failed');
      if (p <= 2) {
        if (waitingForRun) {waitingForRun = false; update({waitingForRun});}
        if (active) {
          socket.send(JSON.stringify({type:p === 1 ? 'end' : 'reset'}));
          update({...defaults});
        }
        active = false;
        received = 0;
        break;
      }
      if (waitingForRun) continue;
      const data = new DataView(core.HEAPU8.buffer, p);
      const stage = data.getUint32(4, true);
      if (!data.getUint32(8, true)) {
        const [difficulty, character, variant, mode, spell, section, phase] =
          new Int32Array(core.HEAPU8.buffer, core._eagler_stream_info(), 7);
        const current = {stage, difficulty, character, variant, mode, spell, section, phase};
        socket.send(JSON.stringify({type:'stage', ...current}));
        update({current, stage});
      }
      active = true;
      socket.send(core.HEAPU8.subarray(p, p + data.getUint32(0, true)));
      received += data.getUint32(12, true);
      update({received, position:received});
    }
  }
  const timer = setInterval(() => {
    try {poll();} catch {socket.close(4001, 'recording failed');}
  }, 150);
  return () => {clearInterval(timer); core._eagler_stream_reset();};
}

// A fresh document gives replay its own SDL callbacks, canvas and MEMFS.
// Only immutable game resources are available, never saves or IndexedDB.
function replayInstance({game, core, canvas, loader}) {
  const doc = canvas.ownerDocument;
  const frame = doc.createElement('iframe');
  frame.title = game + ' replay';
  Object.assign(frame.style, {position:'fixed', inset:'0', width:'100%', height:'100%', border:'0', zIndex:2147483647});
  const url = new URL(loader, doc.baseURI);
  if (url.origin !== doc.location.origin) throw Error('Replay runtime must be same origin');
  const ready = new Promise((resolve, reject) => {
    frame.onload = async () => {
      try {
        const win = frame.contentWindow;
        const view = win.document.querySelector('canvas');
        const m = await win.createReplayModule({canvas:view, noInitialRun:true, eaglerOptions:core.eaglerOptions});
        if (!frame.isConnected) return;
        const copy = (src, dst = src) => {
          if (!core.FS.analyzePath(src).exists) return;
          const mode = core.FS.stat(src).mode;
          if (core.FS.isDir(mode)) {
            m.FS.mkdirTree(dst);
            for (const name of core.FS.readdir(src)) if (name !== '.' && name !== '..') copy(src + '/' + name, dst + '/' + name);
          } else if (core.FS.isFile(mode) && !/\.(?:ogg|mp3)$/i.test(src)) {
            m.FS.writeFile(dst, core.FS.readFile(src), {canOwn:true});
          }
        };
        m.FS.mkdirTree('/save/replay');
        m.FS.mkdirTree('/assets');
        for (const name of ['/fonts','/unifont.otf','/msgothic.ttc','/assets','/' + game + '.dat']) copy(name);
        if (game === 'th16') copy('/game/th16.dat', '/assets/th16.dat');
        m.resetBrowserKeyboard = () => {};
        m['_' + game + '_music_enabled']?.(0);
        m['_' + game + '_render_scale']?.(1);
        if (!m['_' + game + '_initialize']()) throw Error('Replay initialization failed');
        if (game !== 'th16') {
          m['_' + game + '_loop_start']();
          m['_' + game + '_loop_stop']();
        }
        resolve(m);
      } catch (error) { reject(error); }
    };
  });
  frame.srcdoc = '<!doctype html><style>body{margin:0;background:black;display:grid;place-items:center;height:100vh}canvas{width:min(100vw,133.333vh);height:auto}</style>' +
    '<canvas id="canvas" width="640" height="480"></canvas><script type="module">import make from ' +
    JSON.stringify(url.href).replaceAll('<', '\\u003c') + ';window.createReplayModule=make</script>';
  doc.body.append(frame);
  return {ready, dispose:() => frame.remove()};
}

function viewer(runtime, get, update, fail) {
  const {core, game} = runtime;
  const pauseLocal = core[game === 'th16' ? '_sdl_loop_pause' : '_' + game + '_loop_pause'];
  pauseLocal(1);
  const history = [], starts = new Map();
  let instance, m, target, animation, lastTime = 0, credit = 0, bytes = 0, ended = false;
  function append(chunk) {
    const pointer = m._malloc(chunk.byteLength);
    if (!pointer) throw Error('Insufficient replay memory');
    try {
      m.HEAPU8.set(new Uint8Array(chunk), pointer);
      if (!m._eagler_stream_push(pointer, chunk.byteLength)) throw Error('Invalid replay segment');
    } finally {m._free(pointer);}
  }
  function restart() {
    instance?.dispose();
    m = null;
    update({position:0, stage:0, finished:false, buffering:true});
    const next = instance = replayInstance(runtime);
    next.ready.then(module => {
      if (next !== instance) return;
      m = module;
      if (game === 'th15' || game === 'th17') {
        const size = new DataView(history[0]).getUint32(16, true);
        m.FS.writeFile('/save/replay/__live.rpy', new Uint8Array(history[0], 20, size));
      }
      for (const chunk of history) append(chunk);
      schedule();
    }).catch(e => {if (next === instance) fail(e);});
  }
  function schedule() {
    if (m && !get().finished && !animation && (!get().paused || target != null)) animation = requestAnimationFrame(tick);
  }
  function tick(time) {
    animation = 0;
    const state = get();
    const chasing = target != null || (state.followingLive && state.received - state.position > 24);
    credit = chasing ? 120 : Math.min(16, credit + Math.min(100, time - lastTime) * 0.06 * state.rate);
    lastTime = time;
    let {stage, position} = state, waiting = false, finished = false;
    const until = performance.now() + 10;
    try {
      m._sdl_defer?.(1);
      while (credit >= 1 && performance.now() < until) {
        if (target != null && position >= target) {target = null; credit = 0; break;}
        if (position >= state.received) {waiting = true; break;}
        const step = m._eagler_stream_step();
        if (step < 0) throw Error('Replay step failed');
        if (step === 2) {finished = true; target = null; break;}
        if (!step) {waiting = true; break;}
        stage = m._eagler_stream_stage();
        position = (starts.get(stage) ?? 0) + m._eagler_stream_frame();
        --credit;
      }
      m._sdl_commit?.();
    } catch (error) { fail(error); return; }
    finally {m?._sdl_defer?.(0);}
    if (waiting) credit = 0;
    update({stage, position, finished, buffering:waiting && !ended});
    if (!waiting) schedule();
  }
  return {
    packet(chunk) {
      const data = new DataView(chunk);
      if ((bytes += chunk.byteLength + 128) > 4 * 1024 * 1024) throw Error('Replay too large');
      const stage = data.getUint32(4,true), offset = data.getUint32(8,true), count = data.getUint32(12,true);
      if (offset === 0) starts.set(stage, get().received);
      if (starts.get(stage) + offset !== get().received) throw Error('Replay gap');
      history.push(chunk);
      if (m) append(chunk);
      update({received:get().received + count});
      if (!instance) restart();
      schedule();
    },
    reset() {
      instance?.dispose();
      cancelAnimationFrame(animation);
      animation = bytes = credit = history.length = 0;
      target = m = instance = null;
      starts.clear();
      ended = false;
      update({...defaults});
    },
    finish() {ended = true; update({current:null, buffering:false});},
    pause() {target = null; cancelAnimationFrame(animation); animation = 0; update({paused:true, followingLive:false, buffering:false});},
    play() {update({paused:false}); schedule();},
    seek(frame) {
      if (!Number.isSafeInteger(frame) || frame < 0 || frame > get().received) throw RangeError('Frame outside received replay');
      target = frame;
      update({followingLive:false});
      if (frame < get().position) restart();
      schedule();
    },
    goLive() {target = null; update({rate:1, followingLive:true, paused:false}); schedule();},
    dispose() {this.reset(); pauseLocal(0);},
  };
}

export function createSoloSpectator({accountRequest, relayUrl, createSocket = url => new WebSocket(url)}) {
  let runtime, socket, playback, stop, epoch = 0;
  const listeners = new Set();
  let state = {...defaults, game:null, role:'idle', room:null, error:null};
  const get = () => state;
  function update(change) {
    state = Object.freeze({...state, ...change});
    for (const listener of listeners) {
      try {listener(state);} catch (error) {console.error(error);}
    }
  }
  function disconnect(error = null) {
    ++epoch;
    const old = socket;
    socket = null;
    old?.close();
    stop?.();
    stop = null;
    playback?.dispose();
    playback = null;
    update({...defaults, role:'idle', room:null, title:'', error:error?.message ?? null});
  }
  function open(role, fields = {}) {
    const url = new URL(relayUrl());
    url.search = new URLSearchParams({solo:role, ...fields}).toString();
    return createSocket(url.href);
  }
  function list() {
    return new Promise((resolve, reject) => {
      const ws = open('list');
      const timer = setTimeout(() => ws.close(), 15000);
      ws.addEventListener('message', event => {
        try {resolve(JSON.parse(event.data).rooms);} catch (e) {reject(e);}
        finally {ws.close();}
      });
      ws.addEventListener('close', () => {clearTimeout(timer); reject(Error('Cannot list broadcasts'));});
    });
  }
  function connect(role, room) {
    if (!runtime) throw Error('Open a supported single-player game first');
    disconnect();
    const game = runtime.game;
    const ws = socket = open(role, {game, ...(room ? {room} : {})});
    ws.binaryType = 'arraybuffer';
    update({role:'connecting'});
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(Error('Broadcast timeout')), 20000);
      function fail(e) {
        clearTimeout(timer);
        if (socket === ws) disconnect(e);
        reject(e);
      }
      ws.addEventListener('close', event => {
        if (event.code === 1000 && socket === ws && state.role !== 'connecting') disconnect();
        else fail(Error(event.reason || 'Broadcast disconnected'));
      });
      ws.addEventListener('message', async event => {
        if (socket !== ws) return;
        try {
          if (typeof event.data !== 'string') return playback.packet(event.data);
          const message = JSON.parse(event.data);
          switch (message.type) {
            case 'challenge': {
              const {ticket} = await accountRequest('v1/me/room-nickname', {challenge:message.challenge});
              if (socket === ws) ws.send(ticket);
              return;
            }
            case 'published':
              stop = publish(runtime, ws, update);
              break;
            case 'joined':
              playback = viewer(runtime, get, update, fail);
              break;
            case 'reset': playback.reset(); return;
            case 'end': playback.finish(); return;
            case 'stage':
              if (!state.current && state.received) playback.reset();
              update({current:message});
              return;
            default: throw Error('Unknown broadcast message');
          }
          clearTimeout(timer);
          update({role:playback ? 'viewer' : 'publisher', room:message.id, current:message.current, title:message.title});
          resolve(state);
        } catch (e) {fail(e);}
      });
    });
  }
  const settings = () => accountRequest(path);
  async function launch(source) {
    if (source?.core && source.core === runtime?.core) return;
    disconnect();
    runtime = products.has(source?.game) && source.core?._eagler_stream_read ? source : null;
    update({game:runtime?.game ?? null});
    if (!runtime) return;
    const token = epoch;
    try {
      const prefs = await settings();
      if (token === epoch && prefs.visibility === 'public') await connect('publish');
    } catch (error) {if (token === epoch) update({error:error.message});}
  }
  async function configure(visibility, title) {
    if (!['off', 'public'].includes(visibility)) throw RangeError('Expected off or public');
    if (visibility === 'off' && !playback) disconnect();
    const token = epoch;
    title ??= (await settings()).title;
    const prefs = await accountRequest(path, {visibility, title});
    if (token === epoch && runtime && prefs.visibility === 'public' && !playback) {
      if (state.role === 'publisher') update({title:prefs.title});
      else await connect('publish');
    }
    return prefs;
  }
  function player() {
    if (!playback) throw Error('Join a broadcast first');
    return playback;
  }
  const api = {
    settings, configure, list, state:get,
    subscribe(fn) {listeners.add(fn); fn(state); return () => listeners.delete(fn);},
    join: id => connect('watch', id),
    leave: () => disconnect(),
    pause: () => player().pause(), play: () => player().play(),
    seek: frame => player().seek(frame), goLive: () => player().goLive(),
    setRate(rate) {
      if (!Number.isFinite(rate) || rate < 0.25 || rate > 8) throw RangeError('Rate must be 0.25 to 8');
      player();
      update({rate, followingLive:false});
    },
  };
  return {api, launch};
}
