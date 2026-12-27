import {createHmac, randomUUID} from 'node:crypto';
import {roomAccount} from '../../../common/contracts/account-nickname-ticket.mjs';
import {verifyReplayReceipt} from '../../../common/contracts/competition-replay-receipt.mjs';
import {nicknameAddressScope} from '../../../common/server/nicknames/nickname-request-guard.mjs';
import {createCompetitionOutbox} from './competition-outbox.mjs';

export function createAccountServices({env = process.env, onRetract, onStored, fetch: request = globalThis.fetch} = {}) {
  const ticketKey = env.ACCOUNT_RELAY_SECRET;
  if (!ticketKey) return {};
  if (ticketKey.length < 32) throw Error('Invalid ACCOUNT_RELAY_SECRET');
  const identity = {
    challenge: () => randomUUID(),
    verify: (challenge, ticket) => roomAccount(ticketKey, challenge, ticket),
  };
  const base = env.ACCOUNT_API_INTERNAL_URL || 'http://127.0.0.1:18410';
  const secret = env.CHAT_BRIDGE_SECRET || ticketKey;
  const roomNamespace = env.ACCOUNT_CHAT_ROOM_NAMESPACE || '';
  const file = env.EAGLER_NETPLAY_COMPETITION_OUTBOX || env.EAGLER_NETPLAY_TH09_OUTBOX;
  const chatEnabled = env.EAGLER_NETPLAY_ACCOUNT_CHAT !== '0';
  if (!chatEnabled && !file) return {identity};
  if (!secret || secret.length < 32) throw Error('Set CHAT_BRIDGE_SECRET');
  if (roomNamespace && !/^[a-z][a-z0-9-]{0,15}$/.test(roomNamespace)) throw Error('Invalid chat room namespace');
  const storageRoom = room => roomNamespace ? roomNamespace + ':' + room : room;
  const scopedInput = input => roomNamespace && input.room ? {...input, room: storageRoom(input.room)} : input;
  const roomMessage = (message, room) => roomNamespace ? {...message, room} : message;
  const stop = new AbortController();
  async function call(path, body, service = 'chat') {
    const response = await request(new URL(`/api/internal/${service}/${path}`, base), {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(body ? (path === 'reports' ? 20000 : 10000) : 35000)]),
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 200000) throw Error('Account API response too large');
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!response.ok)
      throw Object.assign(Error('Account API request failed'), {
        status: response.status,
        code: data.code || 'service-unavailable',
        retryAt: data.retryAt || 0,
      });
    return data;
  }
  const outbox = file && createCompetitionOutbox({
    file,
    send: round => {
      const {game = 'th09', duelId, roundId, replay} = round;
      if (replay) return call('replays', {duelId, roundId, replay}, game);
      return call('rounds', scopedInput({...round, requestReplayUpload: !!round.characters && round.players.some(Boolean)}), game);
    },
    onStored,
  });
  const competition = outbox ? {
    enqueue: outbox.enqueue,
    replayReceipt: (receipt, game) => verifyReplayReceipt(secret, receipt, Date.now(), game),
  } : undefined;
  const chat = chatEnabled ? createChat({call, stop, ticketKey, storageRoom, scopedInput, roomMessage, onRetract}) : undefined;
  return {
    identity, chat, competition,
    close() {
      stop.abort();
      outbox?.close();
    },
  };
}

function createChat({call, stop, ticketKey, storageRoom, scopedInput, roomMessage, onRetract}) {
  const removed = new Map();
  let cursor = 0;
  async function poll() {
    while (!stop.signal.aborted) {
      try {
        const events = await call('events?after=' + cursor);
        for (const event of events) {
          if (!Number.isSafeInteger(event.id) || event.id <= cursor) continue;
          cursor = event.id;
          removed.set(event.userId, Math.max(removed.get(event.userId) || 0, event.throughId));
          if (removed.size > 10000) removed.delete(removed.keys().next().value);
          onRetract?.({
            type: 'chat-retract',
            authorId: event.userId,
            throughId: event.throughId,
            bannedUntil: event.bannedUntil,
          });
        }
      } catch {
        if (!stop.signal.aborted)
          await new Promise((resolve) => {
            const timer = setTimeout(done, 1000);
            function done() {
              clearTimeout(timer);
              stop.signal.removeEventListener('abort', done);
              resolve();
            }
            stop.signal.addEventListener('abort', done, { once: true });
          });
      }
    }
  }
  if (onRetract) void poll();
  return {
    async history(room) {
      const data = await call('history?room=' + encodeURIComponent(storageRoom(room)));
      return {
        ...data,
        entries: data.entries.filter((message) => message.messageId > (removed.get(message.authorId) || 0))
          .map(message => roomMessage(message, room)),
      };
    },
    status: (account) =>
      call(
        'status?userId=' + encodeURIComponent(account.userId) + '&sessionId=' + encodeURIComponent(account.sessionId),
      ),
    async send(input) {
      const message = await call('messages', scopedInput(input));
      return message.messageId > (removed.get(message.authorId) || 0) ? roomMessage(message, input.room) : null;
    },
    report(input, address) {
      const report = input.userId ? input : {
        ...input,
        guestKey: 'guest:' + createHmac('sha256',ticketKey).update('chat-report-ip:').update(nicknameAddressScope(address)).digest('hex'),
      };
      return call('reports', scopedInput(report));
    },
  };
}
