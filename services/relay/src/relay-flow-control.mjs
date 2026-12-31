// Resource limits belong to the shared relay, independent of game identity.
// Current input packets carry at most 32 samples; 16 KiB leaves ample headroom.
export const RELAY_LIMITS = Object.freeze({
  messageBytes: 64 * 1024,
  gameplayBytes: 16 * 1024,
  controlBytes: 32 * 1024,
  bufferedBytes: 256 * 1024,
  delayedMessages: 1024,
  historyBytes: 1024 * 1024,
  historyFrames: 8192,
});

// Retain the current th09 match, independently of native playback queue size.
// 20 minutes of T9SP/2 charge inputs occupy about 9 MiB. This byte budget
// leaves room for longer matches and metadata without a frame/time cutoff.
export const TH09_SPECTATOR_HISTORY_LIMITS = Object.freeze({
  ...RELAY_LIMITS,
  historyFrames: 262144,
  historyBytes: 16 * 1024 * 1024,
});

// Pack inputs into 64 KiB pages. Only replay readers need individual Buffer views.
// Frame offsets stay stable while a late viewer catches up to a live writer.
const pageBytes = RELAY_LIMITS.messageBytes;
export class SpectatorHistory {
  #pages = [];
  #ends = [0];

  get length() { return this.#ends.length - 1; }
  get byteLength() { return this.#ends[this.length]; }

  push(packet) {
    if (!packet.length || packet.length > pageBytes) throw new RangeError('invalid spectator packet size');
    const start = this.byteLength;
    const offset = start % pageBytes;
    if (!offset || offset + packet.length > pageBytes) this.#pages.push(Buffer.allocUnsafeSlow(pageBytes));
    const page = this.#pages[Math.floor(start / pageBytes)];
    const first = Math.min(packet.length, pageBytes - offset);
    if (first === packet.length) page.set(packet, offset);
    else {
      page.set(packet.subarray(0, first), offset);
      this.#pages.at(-1).set(packet.subarray(first));
    }
    this.#ends.push(start + packet.length);
  }

  at(index) {
    if (index < 0 || index >= this.length) return;
    const start = this.#ends[index];
    const page = Math.floor(start / pageBytes);
    const offset = start % pageBytes;
    const end = offset + this.#ends[index + 1] - start;
    const first = this.#pages[page].subarray(offset, end);
    return end <= pageBytes ? first : Buffer.concat([first, this.#pages[page + 1].subarray(0, end - pageBytes)]);
  }

  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; ++i) yield this.at(i);
  }

  clear() {
    this.#pages.length = 0;
    this.#ends.length = 1;
  }
}

export function closeTh09HistoryAdmission(run) {
  run.spectatorAdmissionOpen = false;
  run.spectatorHistoryUnavailable = true;
  run.onSpectatorAvailabilityChange?.();
  // A viewer still replaying the prefix cannot bridge an unarchived gap.
  // Live viewers keep consuming directly, without an archive dependency.
  for (const socket of run.spectatorClients.values())
    if (socket.spectatorReplaying) socket.close(1011, 'spectator history unavailable; live players continue');
  run.spectatorHistory = new SpectatorHistory();
  run.spectatorHistoryBytes = 0;
}

export function createRelayMessageGate({
  maxBytes,
  messagesPerSecond,
  bytesPerSecond,
  now = () => performance.now(),
}) {
  let messages = messagesPerSecond * 2,
    bytes = bytesPerSecond * 2,
    last = now();
  return (size) => {
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes)
      return { code: 1009, reason: 'relay message too large' };
    const time = now(),
      elapsed = Math.max(0, time - last) / 1000;
    last = time;
    messages = Math.min(messagesPerSecond * 2, messages + elapsed * messagesPerSecond);
    bytes = Math.min(bytesPerSecond * 2, bytes + elapsed * bytesPerSecond);
    if (messages < 1 || bytes < size) return { code: 1008, reason: 'relay message rate exceeded' };
    --messages;
    bytes -= size;
    return null;
  };
}

export function acceptRelayMessage(socket, data, gate) {
  if (socket.readyState !== 1) return false;
  const failure = gate(typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength);
  if (!failure) return true;
  socket.close(failure.code, failure.reason);
  return false;
}

// Per-peer adapters receive the source selected by the authenticated socket.
// Payload bytes cannot impersonate another seat.
export function relayGameplayPayload(policy,player,payload){
 if(policy?.relaySourceEnvelope!==true)return payload;
 const result=Buffer.allocUnsafe(payload.byteLength+2);result[0]=0xe6;result[1]=player;result.set(payload,2);return result;
}

// JSON objects must not reach Number/String coercion through attacker-supplied
// valueOf/toString properties. Structured SDP/ICE/timing have their own owners.
const numericFields = [
  'to',
  'seat',
  'loadout',
  'percent',
  'playerCount',
  'difficulty',
  'inputDelay',
  'adonisMode',
  'predictionLimit',
];
export function validRelayControlMessage(message) {
  if (
    !message ||
    typeof message !== 'object' ||
    Array.isArray(message) ||
    typeof message.type !== 'string'
  )
    return false;
  for (const field of numericFields) {
    const value = message[field];
    if (value != null && typeof value !== 'number' && typeof value !== 'string') return false;
  }
  for (const field of ['name', 'product'])
    if (message[field] != null && typeof message[field] !== 'string') return false;
  return true;
}

// Pending fault-injection timers count against the same recipient budget as ws
// bufferedAmount. Closing a socket cancels timers and releases their payloads.
export function createBoundedRelaySender({ schedule = setTimeout, cancel = clearTimeout } = {}) {
  const pending = new WeakMap();
  function stateFor(socket) {
    let state = pending.get(socket);
    if (!state) {
      state = { bytes: 0, timers: new Map() };
      pending.set(socket, state);
      socket.once('close', () => {
        for (const timer of state.timers.keys()) cancel(timer);
        state.timers.clear();
        state.bytes = 0;
      });
    }
    return state;
  }
  function send(
    socket,
    payload,
    { binary = false, delayMs = 0, maxBufferedBytes = RELAY_LIMITS.bufferedBytes } = {},
  ) {
    if (socket.readyState !== 1) return false;
    const state = stateFor(socket);
    // Include framing/timer overhead even for empty payloads.
    const size =
      (typeof payload === 'string' ? Buffer.byteLength(payload) : payload.byteLength) + 16;
    if (
      Number(socket.bufferedAmount || 0) + state.bytes + size > maxBufferedBytes ||
      (delayMs > 0 && state.timers.size >= RELAY_LIMITS.delayedMessages)
    ) {
      socket.terminate();
      return false;
    }
    // ws can retain the payload until the kernel accepts it. Never retain a
    // small view into a much larger inbound TCP buffer in either send lane.
    let retained = payload;
    if (typeof payload !== 'string') {
      retained = Buffer.allocUnsafeSlow(payload.byteLength);
      retained.set(
        new Uint8Array(payload.buffer ?? payload, payload.byteOffset ?? 0, payload.byteLength),
      );
    }
    if (delayMs > 0) {
      state.bytes += size;
      const timer = schedule(() => {
        if (!state.timers.delete(timer)) return;
        state.bytes -= size;
        send(socket, retained, { binary, maxBufferedBytes });
      }, delayMs);
      state.timers.set(timer, size);
    } else socket.send(retained, { binary });
    return true;
  }
  return send;
}

export function normalizeRelaySignal(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  let description = null,
    candidate = null;
  const value = message.description;
  if (value != null) {
    if (
      !value ||
      Array.isArray(value) ||
      !['offer', 'answer'].includes(value.type) ||
      typeof value.sdp !== 'string' ||
      Buffer.byteLength(value.sdp) > 16 * 1024
    )
      return null;
    description = { type: value.type, sdp: value.sdp };
  }
  const ice = message.candidate;
  if (ice != null) {
    if (
      !ice ||
      Array.isArray(ice) ||
      typeof ice.candidate !== 'string' ||
      Buffer.byteLength(ice.candidate) > 2048 ||
      !(ice.sdpMid == null || (typeof ice.sdpMid === 'string' && ice.sdpMid.length <= 32)) ||
      !(
        ice.sdpMLineIndex == null ||
        (Number.isInteger(ice.sdpMLineIndex) && ice.sdpMLineIndex >= 0 && ice.sdpMLineIndex <= 8)
      ) ||
      !(
        ice.usernameFragment == null ||
        (typeof ice.usernameFragment === 'string' && ice.usernameFragment.length <= 256)
      )
    )
      return null;
    candidate = {
      candidate: ice.candidate,
      sdpMid: ice.sdpMid ?? null,
      sdpMLineIndex: ice.sdpMLineIndex ?? null,
    };
    if (ice.usernameFragment != null) candidate.usernameFragment = ice.usernameFragment;
  }
  return description || candidate ? { description, candidate } : null;
}

const meshControls = new Set([
  'quality', 'initial', 'settle', 'retire', 'refill', 'fault', 'suggest',
  'confirm', 'survey', 'request', 'ready',
]);

export function normalizeMeshData(data, bytes) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const {kind, serial} = data;
  if (!Number.isSafeInteger(serial) || serial < 0) return null;
  if (kind === 'signal') {
    const signal = serial > 0 && normalizeRelaySignal(data);
    if (!signal || Boolean(signal.description) === Boolean(signal.candidate)) return null;
    return signal.description ? {kind, serial, description:signal.description} : {kind, serial, candidate:signal.candidate};
  }
  // Bound the wire message before re-serializing any optional peer-specific fields.
  return bytes < 1024 && meshControls.has(kind) ? data : null;
}

export function restrictInitialIce(signal, route) {
  const relayOnly = route !== 'direct';
  const keep = candidate => {
    const type = /^candidate:\S+(?: +\S+){5} +typ +(host|srflx|prflx|relay)(?: +|$)/i.exec(candidate)?.[1]?.toLowerCase();
    return candidate === '' || Boolean(type && (type === 'relay') === relayOnly);
  };
  const {description, candidate} = signal;
  return {
    description: description && {...description, sdp: description.sdp.replace(/^a=candidate:[^\r\n]*(?:\r?\n|$)/gm,
      line => keep(line.slice(2).trimEnd()) ? line : '')},
    candidate: candidate && keep(candidate.candidate) ? candidate : null,
  };
}

export function clearSpectatorHistory(run) {
  // TH075 retains timing from publisher opt-in, before frame zero opens admission.
  if ((run.spectatorTimeline || run.th075Spectator) && !run.spectatorStopped) return;
  if (run.spectatorHistory instanceof SpectatorHistory) run.spectatorHistory.clear();
  else run.spectatorHistory.length = 0;
  run.spectatorHistoryBytes = 0;
}

export function stopSpectatorStream(run) {
  if (run.spectatorStopped) return;
  run.spectatorStopped = true;
  run.spectatorAdmissionOpen = false;
  run.onSpectatorAvailabilityChange?.();
  if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
  run.spectatorGraceTimer = null;
  clearSpectatorHistory(run);
  run.admittedSpectators.clear();
  for (const socket of run.spectatorClients.values())
    socket.close(1011, 'spectator stream stopped; players continue');
}

export function hasPendingSpectators(run) {
  for (const id of run.admittedSpectators) if (!run.claimedSpectators.has(id)) return true;
  return false;
}

export function appendSpectatorHistory(run, payload, limits = RELAY_LIMITS, onOverflow = stopSpectatorStream) {
  if (run.spectatorStopped) return false;
  if (
    run.spectatorHistory.length >= limits.historyFrames ||
    (run.spectatorHistoryBytes || 0) + payload.length > limits.historyBytes
  ) {
    // Dropping old frames would make a new spectator start from incomplete
    // history. Let the owner retire either this archive or the optional stream.
    onOverflow(run);
    return false;
  }
  run.spectatorHistory.push(payload);
  run.spectatorHistoryBytes = run.spectatorHistory.byteLength;
  return true;
}
