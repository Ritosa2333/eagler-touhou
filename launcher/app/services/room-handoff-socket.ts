import type {RoomSocket} from './multiplayer-room';

type Owner = 'lobby' | 'game';
type OpenSocket = (url: string) => RoomSocket;

interface Transfer {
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
  currentRoomInstance: () => string | undefined) {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  let active = initial, owner: Owner = 'lobby', supported = false, released = false;
  let transfer: Transfer | undefined;
  function emit(type: string, fields = {}) {
    for (const listener of listeners.get(type) ?? []) listener(fields);
  }

  function finish(next: Transfer, ok: boolean, code?: number, reason?: string) {
    if (next !== transfer) return;
    transfer = undefined;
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
      if (socket === next?.candidate) {
        if (row.type === 'room-handoff-result') {
          if (row.ok !== true || row.owner !== next.owner || row.serial !== next.serial) {
            finish(next, false);
            return;
          }
          active = socket;
          owner = next.owner;
          finish(next, true);
          for (const data of next.initialFrames) emit('message', {data});
        } else if (next.initialFrames.length < 32) next.initialFrames.push(event.data);
        return;
      }
      if (socket !== active) return;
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
          const candidate = next.open(url.href);
          next.candidate = candidate;
          listen(candidate);
          candidate.addEventListener('open', () => {
            if (transfer !== next) return;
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
        owner: target, serial, open, initialFrames: [], resolve,
        timer: setTimeout(() => finish(next, false), 5000),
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
    socket,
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
