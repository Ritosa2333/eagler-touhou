import createWire from './room-wire.mjs';

const validInteger = (value, lo, hi) => Number.isInteger(value) && value >= lo && value <= hi;
const memberId = /^[A-Za-z0-9_-]{8,64}$/;

export function readRoomOptions(options) {
  if (options?.netplayMode === undefined) return null;
  const {netplayPlayer: seat, netplayPlayerCount: players, netplaySeed: seed, netplayDifficulty: difficulty,
    netplayLoadouts: loadouts, netplayInputDelay: delay = 0, netplayChallengeMode: challenge = false} = options;
  const mode = options.netplayAdonisMode ?? 0;
  const predictionLimit = mode === 0 ? (options.netplayPredictionLimit ?? 4) : 0;
  const spectator = options.netplaySpectator === true ? options.netplaySpectatorId : '';
  if (options.netplayMode !== 'lan' || (options.netplaySpectator === true && !memberId.test(spectator ?? '')) ||
      ![0, 1].includes(mode) || !validInteger(predictionLimit, mode === 0 ? 1 : 0, 4) ||
      (mode === 0 && delay !== 0) || !validInteger(players, 2, 3) ||
      !validInteger(seat, 0, players - 1) || !validInteger(seed, 0, 65535) ||
      !validInteger(difficulty, 0, 4) || !validInteger(delay, 0, 8) ||
      !Array.isArray(loadouts) || loadouts.length !== players ||
      loadouts.some(row => !validInteger(row?.character, 0, 2) || !validInteger(row?.shot, 0, 1)) ||
      typeof challenge !== 'boolean') throw new Error('Unsupported THAD room settings');
  if (typeof options.netplayUrl !== 'string' || options.netplayUrl.length > 2048) {
    throw new Error('Invalid THAD relay address');
  }
  const url = new URL(options.netplayUrl), query = url.searchParams;
  const room = query.get('room'), run = query.get('run');
  const role = spectator ? 'spectator' : 'player', otherRole = spectator ? 'player' : 'spectator';
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password || url.hash ||
      !/^thadmp-\d{4,8}$/.test(room ?? '') || !/^[1-9]\d{0,9}$/.test(run ?? '') ||
      query.get(role) !== (spectator || String(seat)) || !memberId.test(query.get('member') ?? '') ||
      ['room', 'run', 'member', role].some(key => query.getAll(key).length !== 1) ||
      [otherRole, 'signal', 'lobby', 'directory'].some(key => query.has(key))) {
    throw new Error('Invalid THAD room membership');
  }
  const playerTypes = loadouts.map(({character, shot}) => character * 2 + shot);
  return {url: url.href, room, run, seat, players, seed, difficulty, delay, playerTypes, challenge, spectator, predictionLimit};
}

const keyBits = Object.freeze({
  ArrowLeft: 1 << 0, ArrowRight: 1 << 1, ArrowUp: 1 << 2, ArrowDown: 1 << 3,
  KeyZ: (1 << 4) | (1 << 6), Enter: 1 << 4, KeyX: (1 << 5) | (1 << 7),
  ShiftLeft: 1 << 8, ShiftRight: 1 << 8, KeyC: 1 << 9, Escape: 1 << 11, KeyR: 1 << 12,
});
const gamepadKey = ['KeyZ', 'KeyX', 'ShiftLeft', 'Escape', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', null, 'Enter', 'KeyC', 'KeyR'];
const encoder = new TextEncoder();
const interval = 1000 / 60;
const forwardLimit = 12;

export function createRoomInput() {
  const held = new Set();
  let tapped = 0;
  return {
    accepts: code => Object.hasOwn(keyBits, code),
    key(code, down) {
      if (!Object.hasOwn(keyBits, code)) return;
      if (down && !held.has(code)) {
        held.add(code);
        tapped |= keyBits[code];
      } else if (!down) {
        held.delete(code);
      }
    },
    clear() {
      held.clear();
      tapped = 0;
    },
    focusHeld() {
      return held.has('ShiftLeft') || held.has('ShiftRight');
    },
    sample(gamepad = 0) {
      // Map Launcher actions to native virtual keys. Pause and retry are
      // confirmed input edges in the room, just like keyboard input.
      let bits = tapped;
      for (const [index, key] of gamepadKey.entries()) {
        if (key && (gamepad & (1 << index))) bits |= keyBits[key];
      }
      for (const code of held) bits |= keyBits[code];
      tapped = 0;
      return bits;
    },
  };
}

export async function startRoom({game, config, options, contentHash, input, onStart, onFinish, onDisconnect, onError, onStatus, onPlayback, prediction, sampleGamepad}) {
  const identity = encoder.encode(JSON.stringify([
    'thad-coop/2', contentHash, config.room, config.run, config.players,
    config.seed, config.difficulty, config.delay, config.playerTypes, config.challenge,
  ]));
  const digest = new DataView(await crypto.subtle.digest('SHA-256', identity));
  const wire = await createWire({eaglerOptions: options});
  if (config.spectator) {
    return startViewer({game, wire, config, abi: digest.getUint32(8), onStart, onFinish, onError, onPlayback});
  }
  const types = config.playerTypes.reduce((packed, type, seat) => packed | (type << (seat * 3)), 0);
  const open = wire.ccall('thad_room_open', 'number',
    ['string', 'number', 'number', 'number', 'number', 'number', 'number', 'number'],
    [config.url, config.seat, config.players, digest.getUint32(0), digest.getUint32(4),
      config.seed, digest.getUint32(8), config.delay]);
  if (!open) {
    wire._thad_room_close();
    throw new Error('Could not open the author room transport');
  }

  let timer, closed = false, started = false, finished = false;
  let nextSample = 0, nextCapture = 0, nextFrame = 0;
  let lastPreviewTime = 0, lastStreamBoundary = -1;
  let lastPreview = null;
  let streamFailed = false;
  const predictionEnabled = !!prediction && config.predictionLimit > 0;
  const readyReserve = config.delay + (predictionEnabled ? 0 : 1);
  function publish(consumed) {
    if (config.seat !== 0 || streamFailed) return;
    const status = game._thad_coop_stage_stream() / Uint32Array.BYTES_PER_ELEMENT;
    if (status) {
      const [generation, start, stage, one, two, three] = game.thadHeapU32.subarray(status, status + 6);
      if (lastStreamBoundary !== start) {
        lastStreamBoundary = start;
        if (wire._thad_stream_stage(generation, start, config.difficulty === 4 ? 7 : stage, config.difficulty, types,
          Number(config.challenge), one, two, three) !== 1) streamFailed = true;
      }
    }
    if (!streamFailed && lastStreamBoundary >= 0 && wire._thad_stream_publish(consumed, Number(finished)) < 0) {
      streamFailed = true;
    }
  }
  function preview(now) {
    if (closed || finished || !started || now - lastPreviewTime < interval - 1) return;
    const consumed = game._thad_coop_frame();
    if (consumed < 0 || consumed !== nextFrame || consumed >= nextCapture + config.delay) return;
    const future = [];
    for (let frame = consumed; frame < consumed + config.predictionLimit && frame < nextCapture + config.delay; frame++) {
      const address = wire._thad_room_forecast(frame);
      if (!address) break;
      const index = address / Uint32Array.BYTES_PER_ELEMENT;
      future.push(Array.from(wire.HEAPU32.subarray(index, index + 3)));
    }
    if (!future.length) return;
    if (lastPreview?.frame === consumed && lastPreview.future.length === future.length &&
        future.every((inputs, tick) => inputs.every((bits, seat) => bits === lastPreview.future[tick][seat]))) return;
    lastPreviewTime = now;
    try {
      if (prediction.render(game, consumed, future, now)) lastPreview = {frame: consumed, future};
    } catch (error) {
      prediction.observation.error = String(error);
      delete game.thadPreviewFrame;
    }
  }
  if (predictionEnabled) game.thadPreviewFrame = preview;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    delete game.thadBeforeFrame;
    delete game.thadPreviewFrame;
    prediction?.close();
    wire._thad_room_close();
    input.clear();
  }
  function pump() {
    try {
      if (!finished && started && game._thad_coop_finished()) {
        finished = true;
        publish(game._thad_coop_final_tick());
        input.clear();
        onFinish();
      }
      const status = wire._thad_room_pump();
      if (status < 0) {
        const reason = finished ? '' : wire.UTF8ToString(wire._thad_room_error()) ||
          (status === -2 ? 'THAD peer disconnected' : 'THAD connection failed');
        close();
        if (!finished) onDisconnect(reason);
        return;
      }
      if (status === 0) return;
      if (finished) {
        publish(game._thad_coop_final_tick());
        return;
      }
      if (!started) {
        if (game._thad_coop_configure_room(config.players, config.seed, config.difficulty, types,
          Number(config.challenge)) !== 1) {
          throw new Error('The native title could not start the THAD room');
        }
        started = true;
        onStart();
      }
      const consumed = game._thad_coop_frame();
      if (consumed < 0) return;
      publish(consumed);
      const now = performance.now();
      if (now - nextSample > 2 * interval) nextSample = now;
      // With prediction, let the engine use the ready frame before sampling
      // another one. This keeps a fresh key press close to the current tick.
      if (now >= nextSample && nextCapture <= consumed + forwardLimit &&
          nextFrame - consumed <= readyReserve && wire._thad_room_can_capture()) {
        nextSample += interval;
        const local = game._thad_coop_touch_sample(config.seat, input.sample(sampleGamepad()));
        if (wire._thad_room_capture(nextCapture, local) !== 1) {
          throw new Error('The author room refused a local input frame');
        }
        nextCapture++;
      }
      while (nextFrame < consumed + forwardLimit) {
        const address = wire._thad_room_prepare(nextFrame);
        if (address === 0) break;
        if (address === 1) throw new Error('Invalid THAD input for a remote seat');
        const start = address / Uint32Array.BYTES_PER_ELEMENT;
        const memory = wire.HEAPU32;
        if (game._thad_coop_confirm_frame(nextFrame, memory[start], memory[start + 1], memory[start + 2]) !== 1 ||
            wire._thad_room_commit(nextFrame) !== 1) throw new Error('The THAD frame queue desynchronized');
        if (prediction) prediction.resolve(nextFrame, memory.subarray(start, start + 3));
        nextFrame++;
      }
      onStatus({seat: config.seat, frame: consumed, captured: nextCapture, confirmed: nextFrame,
        path: globalThis.__eaglerNetplayTransport ?? null, streamFailed, prediction: prediction?.observation ?? null});
    } catch (error) {
      close();
      onError(error);
    }
  }
  game.thadBeforeFrame = () => {
    if (started && !finished && !document.hidden) pump();
  };
  timer = setInterval(pump, 4);
  return {close};
}

function startViewer({game, wire, config, abi, onStart, onFinish, onError, onPlayback}) {
  if (!wire.ccall('thad_view_open', 'number', ['string', 'string', 'number', 'number'],
    [config.url, config.spectator, config.players, abi])) {
    wire._thad_room_close();
    throw new Error('Could not open the author spectator transport');
  }

  let started = false, closed = false, finished = false, queuedThrough = 0, reportAt = 0;
  let report = null;
  function publishView() {
    const address = wire._thad_view_state();
    report = address ? JSON.parse(wire.UTF8ToString(address)) : null;
    onPlayback?.(report);
  }
  function pump() {
    try {
      const status = wire._thad_view_pump();
      if (status < 0) throw new Error('The THAD spectator stream disconnected or sent a frame gap');
      if (!status) return;
      const consumed = game._thad_coop_frame();
      const waitingToStart = started && consumed < 0 && !game._thad_coop_finished();
      const ahead = Math.max(0, queuedThrough - Math.max(0, consumed));
      // A missing native stage consumes no timeline frames. The receiver
      // can still install a seek/restart checkpoint with zero frame budget.
      const size = waitingToStart ? 0 : Math.max(0, (report?.seeking ? 16 : 3) - ahead);
      const address = wire._thad_view_step(size);
      if (!address) throw new Error('The THAD spectator checkpoint could not be restored');
      const pos = address / Uint32Array.BYTES_PER_ELEMENT;
      const memory = wire.HEAPU32;
      const [reset, frames, fast, from, seed, difficulty, challenge, types, one, two, three] =
        memory.subarray(pos, pos + 11);
      if (reset) {
        if (game._thad_coop_configure_viewer(config.players, seed, difficulty, types,
          challenge, one, two, three, Number(started)) !== 1) {
          throw new Error('The native title could not restore the THAD spectator run');
        }
        if (!started) onStart();
        started = true;
        finished = false;
        queuedThrough = 0;
      }
      game.thadViewFastSteps = fast && !finished ? Math.min(12, frames + ahead) : 0;
      for (let offset = 0; offset < frames; ++offset) {
        const start = pos + 12 + offset * 3;
        if (game._thad_coop_confirm_frame(from + offset, memory[start], memory[start + 1], memory[start + 2]) !== 1) {
          throw new Error('The native THAD spectator queue desynchronized');
        }
        queuedThrough = from + offset + 1;
      }
      if (game._thad_coop_finished() && !finished) {
        finished = true;
        onFinish();
      }
      const now = performance.now();
      if (now >= reportAt) {
        reportAt = now + 200;
        publishView();
      }
    } catch (error) {
      close();
      onError(error);
    }
  }
  const timer = setInterval(pump, 8);
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    wire._thad_room_close();
    game.thadViewFastSteps = 0;
    onPlayback?.(null);
  }
  function control({run, action, frame = 0}) {
    if (closed || !report || run !== report.run || !['pause', 'play', 'seek', 'live'].includes(action) ||
      !validInteger(frame, 0, 0xfffffffe) ||
      !wire.ccall('thad_view_control', 'number', ['string', 'string', 'number'], [run, action, frame])) {
      throw new Error('The THAD spectator position is unavailable');
    }
    publishView();
    return {};
  }
  return {close, control};
}
