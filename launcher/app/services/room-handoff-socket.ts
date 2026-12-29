import type {RoomSocket} from './multiplayer-room';

type Owner = 'lobby' | 'game';
type OpenSocket = (url: string) => RoomSocket;

// Only room controls can follow the participant. Probes, credentials and
// resource checks belong to their original connection and bypass this queue.
const handoffTimeout = 5000;
const transferable = new Set([
  'quick-chat', 'free-chat', 'chat-report', 'listen-together', 'set-name',
  'restart-request', 'restart-vote', 'timing-result', 'leave-spectator',
]);
interface Participant {
  instance: string;
  serial: number;
  seat: number;
  lobby: boolean;
}
interface QueuedControls {
  frames: string[];
  bytes: number;
  confirmed?: Participant;
}

interface Transfer {
  expiresAt: number;
  participant?: Participant;
  controls?: QueuedControls;
  owner: Owner;
  serial: number;
  open: OpenSocket;
  candidate?: RoomSocket;
  previousClosed?: boolean;
  initialFrames: unknown[];
  timer: ReturnType<typeof setTimeout>;
  resolve(ok: boolean): void;
}

function isRoomMessage(value: unknown): value is Record<string, unknown> & {type: string} {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

/** Stable room transport for the UI while Relay changes the socket owner. */
export function roomHandoffSocket(initial: RoomSocket, address: string, openLobby: OpenSocket,
  currentRoomInstance: () => string | undefined, clientId: string) {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  let active = initial, owner: Owner = 'lobby', supported = false, released = false;
  let transfer: Transfer | undefined;
  let participant: Participant | undefined;
  function participantIn(value: unknown): Participant | undefined {
    if (typeof value !== 'object' || !value) return;
    const room = value as Record<string, unknown>;
    if (typeof room.roomInstance !== 'string' || !Array.isArray(room.seats) ||
        typeof room.startSerial !== 'number' || !Number.isSafeInteger(room.startSerial) ||
        !['lobby', 'starting', 'running'].includes(String(room.phase))) return;
    const seat = room.seats.findIndex(player => player?.clientId === clientId);
    if (seat < 0 && !(Array.isArray(room.spectators) && room.spectators.some(viewer => viewer?.clientId === clientId))) return;
    return {instance: room.roomInstance, serial: room.startSerial, lobby: room.phase === 'lobby', seat};
  }
  function matches(next: Transfer, member?: Participant) {
    const original = next.participant;
    return original && member && member.instance === original.instance && member.instance === currentRoomInstance() &&
      member.serial === original.serial && member.serial === next.serial &&
      member.seat === original.seat && member.lobby === original.lobby;
  }
  function pending(next: Transfer) {
    if (next.controls && matches(next, participant) && Date.now() < next.expiresAt) return next.controls;
  }
  function flush(next: Transfer) {
    const queue = pending(next);
    if (!queue || active.readyState !== 1) return;
    for (const data of queue.frames) {
      // Never retry a partially written queue on a replacement connection.
      try {active.send(data);} catch {break;}
    }
  }
  function sendControl(payload: Record<string, unknown>): boolean {
    const next = transfer;
    const data = JSON.stringify(payload);
    if (released) return false;
    if (next?.controls && transferable.has(String(payload.type))) {
      const queue = pending(next);
      if (!queue || next.candidate?.readyState !== 1 || queue.frames.length >= 32 ||
          (payload.serial !== undefined && payload.serial !== next.serial)) return false;
      const bytes = new TextEncoder().encode(data).byteLength;
      if (queue.bytes + bytes > 65536) return false;
      queue.frames.push(data);
      queue.bytes += bytes;
      return true;
    }
    if (active.readyState !== 1) return false;
    active.send(data);
    return true;
  }
  function emit(type: string, fields = {}) {
    for (const listener of listeners.get(type) ?? []) listener(fields);
  }

  function finish(next: Transfer, ok: boolean, code?: number, reason?: string) {
    if (next !== transfer) return;
    transfer = undefined;
    next.controls = undefined;
    clearTimeout(next.timer);
    next.resolve(ok);
    if (!ok) {
      next.candidate?.close(code, reason);
      if (next.previousClosed && !released) emit('close', {code: 1006, reason: 'room handoff interrupted'});
    }
  }
  function listen(socket: RoomSocket) {
    socket.addEventListener('open', () => {if (socket === active) emit('open');});
    socket.addEventListener('error', () => {if (socket === active) emit('error');});
    socket.addEventListener('close', row => {
      if (released) return;
      if (socket === transfer?.candidate) {finish(transfer, false); return;}
      if (socket !== active) return;
      if (transfer?.candidate && row.code === 4008 && row.reason === 'room handed off') {
        transfer.previousClosed = true;
        return;
      }
      if (transfer) finish(transfer, false);
      emit('close', {code: row.code, reason: row.reason});
    });
    socket.addEventListener('message', event => {
      if (released) return;
      let row: unknown;
      try {row = JSON.parse(String(event.data));} catch {return;}
      if (!isRoomMessage(row)) return;
      const next = transfer;
      if (socket !== active && socket !== next?.candidate) return;
      if (row.type === 'state' || row.type === 'start' || row.type === 'spectator-start') {
        const member = participantIn(row.room);
        if (next && !matches(next, member)) next.participant = undefined;
        if (socket === active) participant = member;
        else if (next?.controls) next.controls.confirmed = member;
      } else if (next && row.type === 'room-product') next.participant = undefined;
      if (socket === next?.candidate) {
        if (row.type === 'room-handoff-result') {
          if (row.ok !== true || row.owner !== next.owner || row.serial !== next.serial) {
            // Busy is the sole explicit rejection retaining the same
            // participant. An unavailable offer may mean a different run.
            if (row.ok === false && row.code === 'busy' && !next.previousClosed) flush(next);
            finish(next, false);
            return;
          }
          active = socket;
          owner = next.owner;
          participant = next.controls?.confirmed;
          flush(next);
          finish(next, true);
          for (const data of next.initialFrames) emit('message', {data});
        } else if (next.initialFrames.length < 32) next.initialFrames.push(event.data);
        return;
      }
      if (row.type === 'state' && row.roomHandoff === 1) supported = true;
      if (row.type === 'room-handoff-result') {
        if (next && !next.candidate && row.ok === false) finish(next, false);
        return;
      }
      if (row.type === 'room-handoff-ready') {
        if (!next || next.candidate || row.owner !== next.owner || row.serial !== next.serial ||
            typeof row.ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(row.ticket) ||
            typeof row.expiresAt !== 'number' || !Number.isFinite(row.expiresAt) || row.expiresAt <= Date.now()) return;
        try {
          const url = new URL(address);
          const {room, lobby, member} = Object.fromEntries(url.searchParams);
          url.search = new URLSearchParams({room, lobby, member, intent: 'handoff'}).toString();
          const roomInstance = currentRoomInstance();
          if (roomInstance) url.searchParams.set('roomInstance', roomInstance);
          next.expiresAt = Math.min(row.expiresAt, next.expiresAt);
          const candidate = next.open(url.href);
          next.candidate = candidate;
          listen(candidate);
          candidate.addEventListener('open', () => {
            if (transfer !== next) return;
            if (next.expiresAt <= Date.now()) {finish(next, false); return;}
            // Relay may retire the previous owner as soon as it reads this
            // request. Wait for the new owner's snapshot and acknowledgement.
            next.controls = {bytes: 0, frames: []};
            try {candidate.send(JSON.stringify({type: 'complete-room-handoff', ticket: row.ticket}));}
            catch {finish(next, false);}
          });
        } catch {finish(next, false);}
        return;
      }
      emit('message', {data: event.data});
    });
  }
  listen(initial);
  function move(target: Owner, serial: number, open: OpenSocket): Promise<boolean> {
    if (target === owner) return Promise.resolve(true);
    if (released || !supported || transfer || active.readyState !== 1 || !Number.isSafeInteger(serial) || serial < 1)
      return Promise.resolve(false);
    return new Promise(resolve => {
      const next: Transfer = {
        owner: target, serial, participant, open, initialFrames: [], resolve,
        expiresAt: Date.now() + handoffTimeout,
        timer: setTimeout(() => finish(next, false), handoffTimeout),
      };
      transfer = next;
      try {active.send(JSON.stringify({type: 'prepare-room-handoff', owner: target, serial}));}
      catch {finish(next, false);}
    });
  }
  const socket: RoomSocket = {
    get readyState() {
      if (released) return 3;
      // Until the new socket acknowledges, the room can still be closed
      // explicitly even if Relay has already retired the old connection.
      if (transfer?.candidate?.readyState === 1 && active.readyState >= 2) return 0;
      return active.readyState;
    },
    get failedAttempts() {return active.failedAttempts;},
    addEventListener: ((type: string, listener: (event: unknown) => void) => {
      const registered = listeners.get(type) ?? new Set();
      registered.add(listener);
      listeners.set(type, registered);
    }) as RoomSocket['addEventListener'],
    send(data: string) {active.send(data);},
    close(code?: number, reason?: string) {
      if (transfer) finish(transfer, false, code, reason);
      active.close(code, reason);
    },
  };
  return {
    socket, sendControl,
    toGame: (serial: number, openGame: OpenSocket) => move('game', serial, openGame),
    toLobby(serial: number) {
      if (transfer?.owner === 'game') finish(transfer, false);
      return move('lobby', serial, openLobby);
    },
    releaseGame() {
      if (transfer?.owner === 'game') finish(transfer, false);
      if (owner !== 'game' || released) return;
      released = true;
      if (transfer) finish(transfer, false);
      try {active.close(1000, 'reconnect room');} catch {}
      // A destroyed iframe cannot be relied on to dispatch its WebSocket close event.
      emit('close', {code: 1006, reason: 'room game document closed'});
    },
  };
}
