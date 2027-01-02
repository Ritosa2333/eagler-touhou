import {randomUUID} from 'node:crypto';
import {acceptRelayMessage, createRelayMessageGate} from './relay-flow-control.mjs';

const games = new Set(['th13', 'th15', 'th16', 'th17']);
const maxRun = 4 * 1024 * 1024;
const maxHistory = 32 * 1024 * 1024;

function stageInfo(value) {
  const {stage, difficulty, character, variant, mode, spell, section, phase} = value;
  const valid = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!valid(stage, 7) || !stage || !valid(difficulty, 4) || !valid(character, 3) ||
      !valid(variant, 255) || !valid(mode, 3) || !valid(spell + 1, 10000) ||
      !valid(section, 1000000) || !valid(phase, 10000)) return null;
  return {stage, difficulty, character, variant, mode, spell, section, phase};
}

export function createSoloBroadcasts({accounts, abuseGuard, sendBounded}) {
  const rooms = new Map();
  let retained = 0;
  const send = (socket, message) => sendBounded(socket, JSON.stringify(message));
  const reject = socket => socket.close(1008, 'broadcast unavailable');
  const summary = room => ({
    id: room.id, game: room.game, title: room.title, username: room.account.profile?.username,
    nickname: room.account.name, current: room.current, viewers: room.viewers.size,
  });
  function clear(room) {
    retained -= room.bytes;
    room.bytes = room.frames = 0;
    room.history = [];
    room.current = room.next = null;
  }
  function close(room) {
    if (!rooms.delete(room.id)) return;
    clearInterval(room.timer);
    abuseGuard.releaseRoom(room.id);
    clear(room);
    for (const peer of room.viewers) peer.close(1000, 'broadcast ended');
    room.host.close(1000, 'broadcast ended');
  }
  // Recheck on discovery and admission. A revoked session also closes an
  // already connected stream. Concurrent lookups share a single in-flight call.
  function refresh(room) {
    return room.check ??= accounts.soloStatus(room.account).then(settings => {
      if (settings.visibility !== 'public') return close(room);
      room.title = settings.title || room.account.name;
      return rooms.has(room.id);
    }).catch(() => close(room)).finally(() => {room.check = null;});
  }
  function publish(socket, game) {
    if (!accounts.identity || !accounts.soloStatus || !games.has(game)) return reject(socket);
    const challenge = accounts.identity.challenge();
    send(socket, {type: 'challenge', challenge});
    const timeout = setTimeout(() => reject(socket), 15000);
    socket.once('close', () => clearTimeout(timeout));
    socket.once('message', async (data, binary) => {
      if (binary || data.length > 1024) return reject(socket);
      const account = accounts.identity.verify(challenge, data.toString());
      if (!account?.userId || !account.sessionId) return reject(socket);
      const prefs = await accounts.soloStatus(account).catch(() => null);
      if (socket.readyState !== 1) return;
      const id = randomUUID();
      if (prefs?.visibility !== 'public' || rooms.size >= 32 || !abuseGuard.createRoom(id, socket.relayAddress))
        return reject(socket);
      clearTimeout(timeout);
      const room = {id, game, host: socket, account, title: prefs.title || account.name, viewers: new Set(), bytes: 0};
      clear(room);
      rooms.set(id, room);
      room.timer = setInterval(() => refresh(room), 5000);
      socket.once('close', () => close(room));
      const gate = createRelayMessageGate({maxBytes: 32768, messagesPerSecond: 60, bytesPerSecond: 128 * 1024});
      socket.on('message', (data, binary) => {
        if (!acceptRelayMessage(socket, data, gate)) return;
        if (!binary) {
          let control;
          try { control = JSON.parse(data); } catch { return reject(socket); }
          if (control?.type === 'reset' || control?.type === 'end') {
            clear(room);
            for (const peer of room.viewers) send(peer, {type: control.type});
            return;
          }
          if (control?.type !== 'stage' || !(room.next = stageInfo(control))) reject(socket);
          return;
        }
        if (data.length < 26 || data.readUInt32LE() !== data.length) return reject(socket);
        const stage = data.readUInt32LE(4), offset = data.readUInt32LE(8), count = data.readUInt32LE(12);
        const header = data.readUInt32LE(16);
        if (!count || count > 256 || header > 16384 || 20 + header + count * 6 > data.length ||
            (offset === 0 ? !header || room.next?.stage !== stage || (room.current && stage !== room.current.stage + 1)
              : header || room.current?.stage !== stage || room.frames !== offset)) return reject(socket);
        if (!offset) {
          room.current = room.next;
          room.next = null;
          for (const peer of room.viewers) send(peer, {type:'stage', ...room.current});
        }
        // Account for Buffer and array overhead, even for very short packets.
        const size = data.length + 128;
        if (room.bytes + size > maxRun || retained + size > maxHistory) return socket.close(1009, 'broadcast history full');
        retained += size;
        room.bytes += size;
        room.frames = offset + count;
        // ws can hand us a slice of a larger TCP buffer. Store only the charged bytes.
        const copy = Buffer.allocUnsafeSlow(data.length);
        copy.set(data);
        room.history.push(copy);
        for (const peer of room.viewers) sendBounded(peer, data, {binary:true});
      });
      send(socket, {type:'published', ...summary(room)});
    });
  }
  async function view(socket, params) {
    const id = params.get('room');
    if ((id && !/^[a-f0-9-]{36}$/.test(id)) || !abuseGuard.allowRoomLookup(socket.relayAddress, id || 'solo')) return reject(socket);
    socket.on('message', () => reject(socket));
    if (params.get('solo') === 'list') {
      const entries = [...rooms.values()];
      await Promise.all(entries.map(refresh));
      send(socket, {type:'list', rooms:entries.filter(room => rooms.has(room.id)).map(summary)});
      return socket.close(1000);
    }
    const room = rooms.get(id);
    if (params.get('solo') !== 'watch' || !room || room.game !== params.get('game') ||
        !await refresh(room) || room.viewers.size >= 32) return reject(socket);
    if (socket.readyState !== 1) return;
    room.viewers.add(socket);
    socket.once('close', () => room.viewers.delete(socket));
    send(socket, {type:'joined', ...summary(room)});
    for (const data of room.history)
      if (!sendBounded(socket, data, {binary:true, maxBufferedBytes:maxRun})) break;
  }
  return (socket, params) => params.get('solo') === 'publish'
    ? publish(socket, params.get('game')) : void view(socket, params).catch(() => reject(socket));
}
