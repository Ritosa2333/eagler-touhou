import {multiplayerProductIdForGame, type GameId} from '../../src/contracts/product-catalog.mts';
import {replayStorageLocation} from '../../src/launcher/replay-storage-policy.mts';
import {acquireSaveLock, type ProductLock} from './save-lock';

export interface SaveHost {
  readonly navigator?: Pick<Navigator, 'locks'>;
  readonly indexedDB?: IDBFactory;
}

export class RuntimeSaveBusyError extends Error {}
export type RuntimeSaveWriter = ProductLock & {readonly nativeLock: boolean};

export function coordinatesLocalSave(game: GameId): boolean {
  return game === 'th08' || game === 'th09' || game === 'th10';
}

// Emscripten reconciles the entire mount, including files not touched by
// this tab. Language folders in one database must share a single writer.
export function runtimeSaveKey(game: GameId, variant: string): string | null {
  if (!coordinatesLocalSave(game)) return null;
  if (variant === 'normal') return `eagler:solo-save:${replayStorageLocation(game).database}`;
  if (variant !== 'multiplayer') return null;
  const product = multiplayerProductIdForGame(game);
  if (!product) throw new Error('Missing multiplayer storage identity');
  return `eagler:multiplayer-save:${replayStorageLocation(product).database}`;
}

// A frozen tab can miss any localStorage heartbeat and later flush stale
// files. An open connection excludes version upgrades until its owner leaves.
// This empty coordination database never opens or upgrades the IDBFS store.
function claimWriterConnection(factory: IDBFactory, key: string): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) {db?.close(); return;}
      settled = true;
      clearTimeout(timeout);
      resolve(db);
    };
    // A frozen holder may not even receive versionchange. Bound both the
    // initial probe and any upgrade queued behind a previous contender.
    const timeout = setTimeout(() => finish(null), 1500);
    function open(version?: number) {
      let request: IDBOpenDBRequest;
      try {request = factory.open(key, version);}
      catch {finish(null); return;}
      let upgraded = false;
      request.onerror = event => {event.preventDefault(); finish(null);};
      request.onblocked = () => finish(null);
      request.onupgradeneeded = () => {
        if (settled) request.transaction?.abort();
        else upgraded = true;
      };
      request.onsuccess = () => {
        const db = request.result;
        if (upgraded) {finish(db); return;}
        db.close();
        if (settled) return;
        // An existing database needs one upgrade. A peer that got the same
        // version first is the only writer, even if our open also succeeded.
        if (version === undefined) open(db.version + 1);
        else finish(null);
      };
    }
    open();
  });
}

export async function reserveSaveWriter(host: SaveHost, key: string): Promise<RuntimeSaveWriter | null> {
  let fast: ProductLock | null = null;
  try {
    // Web Locks reject busy requests without queuing. Tabs with different
    // API availability must still contend for the same database connection.
    const locks = host.navigator?.locks;
    if (locks) {
      fast = await acquireSaveLock(key, locks, undefined);
      if (!fast) return null;
    }
    const factory = host.indexedDB;
    if (!factory) return fast && {...fast, nativeLock: true};
    const db = await claimWriterConnection(factory, key);
    if (!db) {fast?.release(); return null;}
    const controller = new AbortController();
    db.onclose = () => controller.abort();
    return {
      nativeLock: !!fast,
      signal: controller.signal,
      assert: () => !controller.signal.aborted && (!fast || fast.assert()),
      release() {
        db.close();
        fast?.release();
        controller.abort();
      },
    };
  } catch {
    fast?.release();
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
