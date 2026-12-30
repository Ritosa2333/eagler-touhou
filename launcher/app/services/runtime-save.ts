import {claimWriterConnection, saveMigrationStore as migrationStore, saveWriterKey} from '../../../common/browser/save-sync.mjs';
import {multiplayerProductIdForGame, type GameId} from '../../src/contracts/product-catalog.mts';
import {replayStorageLocation} from '../../src/launcher/replay-storage-policy.mts';
import {acquireSaveLock, type ProductLock} from './save-lock';
import {readPackageLeaseIds} from '../../package/package-store.mjs';
import {openIdbfsDatabase} from './idbfs';

export interface SaveHost {
  readonly navigator?: Pick<Navigator, 'locks'>;
  readonly indexedDB?: IDBFactory;
}

export class RuntimeSaveBusyError extends Error {}
export type RuntimeSaveWriter = ProductLock & {
  readonly nativeLock: boolean;
  readonly olderTabs?: OlderTabs;
  firstMigration?(): Promise<FirstSaveMigration | null>;
};
type OlderTabs = {
  conflicts(): Promise<string[]>;
  confirm(ids: readonly string[]): void;
};
export type FirstSaveMigration = OlderTabs & {finish(): Promise<void>};
const temporarySoloGames = ['th11','th15','th17','th20'] as const;
const soloGames = ['th08','th09','th10', ...temporarySoloGames] as const;

export function coordinatesLocalSave(game: GameId): boolean {
  return soloGames.some(id => id === game);
}

export function allowsTemporarySolo(game: GameId): boolean {
  return temporarySoloGames.some(id => id === game);
}

// Old launchers retain the package before opening a document, but may only
// acquire the product lock AFTER that document has flushed its first migration.
// Identify our own leases (including rooms) without treating that historical
// hint as proof that a writer is still alive.
export function runtimeLeaseId(game: string, variant: string, epoch: number): string {
  const mode = soloGames.some(id => id === game) ? `${variant}-` : '';
  return `runtime-${game}-${mode}${epoch}-${Math.random().toString(36).slice(2)}`;
}

async function hasMigrated(factory: IDBFactory, name: string): Promise<boolean> {
  const db = await openIdbfsDatabase(factory, name);
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('FILE_DATA', 'readonly');
      const request = tx.objectStore('FILE_DATA').getKey(`${name}/.migration-v3`);
      tx.oncomplete = () => resolve(request.result !== undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {db.close();}
}

// This one flag lives on the coordination connection we already hold. A
// cancelled ready document may have written the IDBFS migration marker, but
// the next tab still needs to check for older pages, even without localStorage.
function pendingMigration(db: IDBDatabase, pending?: boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(migrationStore, pending === undefined ? 'readonly' : 'readwrite');
    const store = tx.objectStore(migrationStore);
    const read = pending === undefined ? store.get('pending') : null;
    if (pending === true) store.put(true, 'pending');
    if (pending === false) store.delete('pending');
    tx.oncomplete = () => resolve(pending ?? read?.result === true);
    tx.onabort = () => reject(tx.error);
  });
}

function trackOlderTabs(factory: IDBFactory, game: GameId): OlderTabs {
  // Confirmation only covers these exact documents for this writer. A new
  // page can use the same epoch and package but has a different lease ID.
  const confirmed = new Set<string>();
  const legacy = new RegExp(`^runtime-${game}-[0-9]+-`);
  return {
    async conflicts() {
      const leases = await readPackageLeaseIds(game, {indexedDBFactory: factory});
      return leases.filter(id => legacy.test(id) && !confirmed.has(id));
    },
    confirm(ids: readonly string[]) {for (const id of ids) confirmed.add(id);},
  };
}

async function firstSaveMigration(factory: IDBFactory, db: IDBDatabase, game: GameId, tabs: OlderTabs): Promise<FirstSaveMigration | null> {
  if (!await pendingMigration(db)) {
    if (await hasMigrated(factory, replayStorageLocation(game).database)) return null;
    await pendingMigration(db, true);
  }
  return {...tabs, async finish() {await pendingMigration(db, false);}};
}

// Emscripten reconciles the entire mount, including files not touched by
// this tab. Language folders in one database must share a single writer.
export function runtimeSaveKey(game: GameId, variant: string): string | null {
  if (!coordinatesLocalSave(game)) return null;
  if (variant === 'normal') return saveWriterKey(replayStorageLocation(game).database, false);
  if (variant !== 'multiplayer' || game === 'th20') return null;
  const product = multiplayerProductIdForGame(game);
  if (!product) throw new Error('Missing multiplayer storage identity');
  return saveWriterKey(replayStorageLocation(product).database, true);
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
    const game = soloGames.find(id => runtimeSaveKey(id, 'normal') === key);
    const migrates = game === 'th08' || game === 'th10';
    const db = await claimWriterConnection(factory, key, migrates);
    if (!db) {fast?.release(); return null;}
    const controller = new AbortController();
    db.onclose = () => controller.abort();
    const olderTabs = game ? trackOlderTabs(factory, game) : undefined;
    return {
      nativeLock: !!fast,
      olderTabs,
      firstMigration: migrates && olderTabs ? () => firstSaveMigration(factory, db, game, olderTabs) : undefined,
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
