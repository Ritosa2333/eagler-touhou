import {createHmac, timingSafeEqual} from 'node:crypto';

const receiptPattern = /^([a-f0-9-]{36})\.(\d{1,16}:\d{1,16})\.(\d{13})\.([A-Za-z0-9_-]{43})$/;
const signature = (secret, claim, game) => createHmac('sha256', secret).update(game+'-replay-saved-v1:').update(claim).digest();

export function signReplayReceipt(secret, {duelId, roundId, uploadedAt}, game='th09') {
  const claim = [duelId, roundId, uploadedAt].join('.');
  return claim + '.' + signature(secret, claim, game).toString('base64url');
}

export function verifyReplayReceipt(secret, receipt, now = Date.now(), game='th09') {
  if (typeof receipt !== 'string' || receipt.length > 160) return null;
  const parts = receipt.match(receiptPattern);
  if (!parts) return null;
  const [, duelId, roundId, at, signed] = parts;
  const uploadedAt = Number(at);
  if (uploadedAt > now + 5000 || now - uploadedAt > 300000) return null;
  const expected = signature(secret, [duelId, roundId, at].join('.'),game);
  const actual = Buffer.from(signed, 'base64url');
  return actual.length === expected.length && timingSafeEqual(actual, expected)
    ? {duelId, roundId, uploadedAt} : null;
}
