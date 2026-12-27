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
export async function uploadReplay(grant, bytes, apiOrigin = '') {
  if (!validReplayGrant(grant) || !ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT !== 1 ||
      bytes.byteLength < 1 || bytes.byteLength > COMPETITIONS[grant.game].replayLimit) return;
  const {token, expiresAt} = grant;
  // Copy out of the game frame before the Launcher unloads it.
  const body = new Uint8Array(bytes);
  for (let delay = 250; Date.now() < expiresAt; delay = Math.min(delay * 2, 5000)) {
    try {
      const response = await fetch(apiOrigin + competitionPath(grant.game,'replays'), {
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

// The Host keeps upload bytes alive after the game iframe exits. Match identity
// includes the game so a late grant can never consume another title's recording.
export function createReplayUploads(game,{now=Date.now,upload=uploadReplay,apiOrigin=''}={}) {
  const entries=new Map();let closed=false;
  function entry(start){let value=entries.get(start);if(!value){
    if(entries.size>=2){const [oldest,old]=entries.entries().next().value;if(!old.pending)old.resolve?.();entries.delete(oldest);}
    value={};entries.set(start,value);
  }return value;}
  function publish(start,value){
    if(value.pending||!value.bytes||!value.grant)return;
    value.pending=true;const bytes=value.bytes;delete value.bytes;
    void upload(value.grant,bytes,apiOrigin).then(value.resolve,()=>value.resolve?.()).finally(()=>{if(entries.get(start)===value)entries.delete(start);});
  }
  return {
    capture(session,start,bytes){if(closed||typeof session!=='string'||session.length>160||!Number.isSafeInteger(start)||start<0||(!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1)||!bytes.length||bytes.length>COMPETITIONS[game].replayLimit)return;
      const key=session+':'+start;const value=entry(key);if(value.pending||value.bytes)return;value.bytes=new Uint8Array(bytes);publish(key,value);},
    request(grant){if(closed||grant?.game!==game||!validReplayGrant(grant)||typeof grant.session!=='string'||grant.session.length>160||!Number.isSafeInteger(grant.start)||grant.start<0)return Promise.resolve();
      const key=grant.session+':'+grant.start;const value=entry(key);if(value.promise)return value.promise;value.grant=grant;
      value.promise=new Promise(resolve=>{value.resolve=resolve;});
      const timer=setTimeout(()=>{if(!value.pending){if(entries.get(key)===value)entries.delete(key);value.resolve();}},Math.max(0,grant.expiresAt-now()));
      value.promise.finally(()=>clearTimeout(timer));publish(key,value);return value.promise;},
    close(){closed=true;for(const [start,value]of entries)if(!value.pending){value.resolve?.();entries.delete(start);}},
  };
}
