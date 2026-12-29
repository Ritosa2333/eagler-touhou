import {COMPETITIONS,isCompetition,competitionPath} from '../contracts/competition.mjs';
/** @typedef {{game: string, token: string, expiresAt: number, notify?: boolean}} ReplayGrant */

/** @param {ReplayGrant} grant */
export function validReplayGrant(grant) {
  const now = Date.now();
  return isCompetition(grant?.game) && typeof grant?.token === 'string' && /^[A-Za-z0-9_.:-]{1,153}$/.test(grant.token) &&
    Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now && grant.expiresAt <= now + 180_000;
}

/**
 * @param {ReplayGrant} grant
 * @param {Uint8Array} bytes
 */
export async function uploadReplay(grant, bytes) {
  if (!validReplayGrant(grant) || !ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT !== 1 ||
      bytes.byteLength < 1 || bytes.byteLength > COMPETITIONS[grant.game].replayLimit) return;
  const {token, expiresAt} = grant;
  // Copy out of the game frame before the Launcher unloads it.
  const body = new Uint8Array(bytes);
  for (let delay = 250; Date.now() < expiresAt; delay = Math.min(delay * 2, 5000)) {
    try {
      const response = await fetch(competitionPath(grant.game,'replays'), {
        method: 'POST',
        headers: {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/octet-stream'},
        body,
        credentials: 'omit',
        redirect: 'error',
        keepalive: body.length <= 60 * 1024,
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) {
        const result = await response.json();
        return typeof result.receipt === 'string' ? result.receipt : undefined;
      }
      if (response.status < 500 && response.status !== 408 && response.status !== 429) return;
    } catch {
      // Retry independently of the game connection.
    }
    if (Date.now() + delay >= expiresAt) return;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

// The Host outlives a game frame and a room. The launcher binds the same
// owner and duel to both halves before either the recording or grant arrives.
// Older standalone callers have only one owner for the queue's lifetime.
export function replayMatchKey(session, start, replayScope = '') {
  return JSON.stringify([replayScope, session, start]);
}

export function createReplayUploads(game, {now = Date.now, upload = uploadReplay} = {}) {
  // Keep at most two unmatched recordings or grants. Once paired, repeated
  // requests can share a receipt without retaining the recording bytes.
  const waiting = new Map(), uploads = new Map();
  let closed = false;

  function uploaded(key) {
    const time = now();
    for (const [id, task] of uploads) if (task.expiresAt <= time) uploads.delete(id);
    return uploads.get(key)?.promise;
  }
  function entry(key) {
    if (!waiting.has(key)) {
      if (waiting.size >= 2) {
        const [oldest, old] = waiting.entries().next().value;
        old.resolve?.();
        waiting.delete(oldest);
      }
      waiting.set(key, {});
    }
    return waiting.get(key);
  }
  async function publish(key, value) {
    if (!value.bytes || !value.grant) return;
    waiting.delete(key);
    clearTimeout(value.timer);
    const task = {expiresAt: value.grant.expiresAt, promise: value.promise};
    uploads.set(key, task);
    let receipt;
    try { receipt = await upload(value.grant, value.bytes); }
    catch { /* A later recording and grant may retry this match. */ }
    if (!receipt && uploads.get(key) === task) uploads.delete(key);
    value.resolve(receipt);
  }
  return {
    capture(session, start, bytes, replayScope) {
      if (closed || typeof session !== 'string' || !session.length || session.length > 160 ||
          !Number.isSafeInteger(start) || start < 0 || !ArrayBuffer.isView(bytes) ||
          bytes.BYTES_PER_ELEMENT !== 1 || !bytes.length || bytes.length > COMPETITIONS[game].replayLimit) return;
      const key = replayMatchKey(session, start, replayScope);
      if (uploaded(key)) return;
      const value = entry(key);
      if (value.bytes) return;
      value.bytes = new Uint8Array(bytes);
      void publish(key, value);
    },
    request(grant) {
      if (closed || grant?.game !== game || !validReplayGrant(grant) || typeof grant.session !== 'string' ||
          !grant.session.length || grant.session.length > 160 ||
          !Number.isSafeInteger(grant.start) || grant.start < 0) return Promise.resolve();
      const key = replayMatchKey(grant.session, grant.start, grant.replayScope);
      const prior = uploaded(key);
      if (prior) return prior;
      const value = entry(key);
      if (value.promise) return value.promise;
      value.grant = grant;
      value.promise = new Promise(resolve => { value.resolve = resolve; });
      value.timer = setTimeout(() => {
        if (waiting.get(key) === value) waiting.delete(key);
        value.resolve();
      }, Math.max(0, grant.expiresAt - now()));
      value.promise.finally(() => clearTimeout(value.timer));
      void publish(key, value);
      return value.promise;
    },
    close() {
      closed = true;
      uploads.clear();
      for (const value of waiting.values()) value.resolve?.();
      waiting.clear();
    },
  };
}
