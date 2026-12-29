import {multiplayerProductIdForGame, type GameId} from '../../src/contracts/product-catalog.mts';
import {replayStorageLocation} from '../../src/launcher/replay-storage-policy.mts';
import {acquireSaveLock, type ProductLock} from './save-lock';

export interface SaveHost {
  readonly navigator?: Pick<Navigator, 'locks'>;
  readonly localStorage?: Storage;
}

export class RoomSaveBusyError extends Error {}

// Emscripten reconciles an entire mount, even when the two rooms only
// changed different languages or files. Lock the database, not a room,
// release, player or individual language folder.
export function multiplayerSaveKey(game: GameId, variant: string): string | null {
  if (variant !== 'multiplayer' || !['th08', 'th09', 'th10'].includes(game)) return null;
  const product = multiplayerProductIdForGame(game);
  if (!product) throw new Error('Missing multiplayer storage identity');
  return 'eagler:multiplayer-save:' + replayStorageLocation(product).database;
}

export async function reserveSaveWriter(host: SaveHost, key: string): Promise<ProductLock | null> {
  try {
    const locks = host.navigator?.locks;
    return await acquireSaveLock(key, locks, locks ? undefined : host.localStorage);
  } catch {
    // A blocked storage API does not grant permission to write a second mirror.
    return null;
  }
}

// A retained program may predate support for the memory-only mount. By
// the time it emits ready, even a spectator can have overwritten a save.
// Check the selected program's own shell before navigating the iframe.
export async function supportsTemporarySave(url: URL, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<boolean> {
  const entry = new URL('shell.mjs', url);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return false;
  signal?.addEventListener('abort', abort, {once: true});
  const timer = setTimeout(abort, 15_000);
  try {
    const response = await fetchImpl(entry.href, {redirect: 'error', cache: 'no-store', signal: controller.signal});
    return response.ok && /^export const temporarySaveVersion=1;$/m.test(await response.text());
  } catch {
    return false;
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(timer);
  }
}
