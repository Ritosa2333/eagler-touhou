import {COMPETITIONS} from '../../../common/contracts/competition.mjs';
import {uploadReplay, validReplayGrant} from '../../../common/browser/competition-replay-upload.mjs';
import {accountsEnabled} from '../release-features';
import {accountReady} from './account-route';

// The queue owns its bytes. A direct call from the th09 iframe must release the frame before probing.
export function uploadHostedTh09Replay(grant: Parameters<typeof uploadReplay>[0], bytes: Uint8Array) {
  if (!ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT !== 1 || !bytes.byteLength ||
      bytes.byteLength > COMPETITIONS.th09.replayLimit) return Promise.resolve(undefined);
  return uploadAccountReplay({...grant, game:'th09'}, new Uint8Array(bytes));
}

export async function uploadAccountReplay(grant: Parameters<typeof uploadReplay>[0], bytes: Uint8Array) {
  if (!accountsEnabled) return;
  while (validReplayGrant(grant)) {
    const endpoint = await accountReady();
    // Once dispatched, only the existing uploader retries, using this same origin and grant.
    if (endpoint) return uploadReplay(grant, bytes, endpoint.origin);
    if (Date.now() + 5_000 >= grant.expiresAt) return;
    await new Promise(resolve => setTimeout(resolve, 5_000));
  }
}
