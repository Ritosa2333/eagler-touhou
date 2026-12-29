import {idbfsBytes, openIdbfsDatabase, type IdBfsEntry} from './idbfs';
import type {ProductId} from '../../src/contracts/product-catalog.mts';
import {isReplayFilePath} from '../../src/launcher/replay-files.mts';
import {isTh09ReplayDirectory, parseTh09ReplayMatch, type Th09ReplayMatch} from '../../src/launcher/th09-replay-match.mts';
import {motionReplayName} from '../../src/launcher/replay-motion.mts';
import {replayStorageLocation} from '../../src/launcher/replay-storage-policy.mts';
import {exportReplayName as th09ReplayName} from '../../../common/formats/th09-motion-replay.mjs';

export interface StoredReplayRow {path: string; size: number; modifiedAt?: number; replayMatch?: Th09ReplayMatch}
export interface StoredReplay extends StoredReplayRow {bytes: Uint8Array}
export interface ReplayStorageSelection {path?: string; directory?: string; language?: string}
export interface ReplayStorageReader {
  read(product: ProductId, selection?: ReplayStorageSelection): Promise<StoredReplay[]>;
  list?(product: ProductId, selection?: ReplayStorageSelection): Promise<StoredReplayRow[]>;
}
function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 255;
  return out;
}

/** thsss persists user files in IndexedDB `thsss-saves`, not Emscripten IDBFS. */
async function readThsssSaves(indexedDB: IDBFactory, validPath: (path: string) => boolean, selection: ReplayStorageSelection): Promise<StoredReplay[]> {
  const database = await new Promise<IDBDatabase | null>((resolve, reject) => {
    let missing = false, settled = false;
    const request = indexedDB.open('thsss-saves');
    request.onupgradeneeded = event => {missing = event.oldVersion === 0; request.transaction?.abort();};
    request.onerror = () => {if (settled) return; settled = true; if (missing) resolve(null); else reject(request.error);};
    request.onsuccess = () => {
      const opened = request.result;
      if (settled) {opened.close(); return;}
      settled = true;
      if (opened.version !== 1 || !opened.objectStoreNames.contains('files')) {opened.close(); reject(new Error('无法识别本地存储版本')); return;}
      opened.onversionchange = () => opened.close();
      resolve(opened);
    };
  });
  if (!database) return [];
  try {
    return await new Promise<StoredReplay[]>((resolve, reject) => {
      const transaction = database.transaction('files', 'readonly');
      const store = transaction.objectStore('files');
      const request = store.openCursor();
      const files: StoredReplay[] = [];
      let failed: Error | null = null;
      request.onsuccess = () => {
        if (failed) return;
        const cursor = request.result;
        if (!cursor) return;
        try {
          const key = String(cursor.key || '');
          const replay = key.match(/^Replay\/([^/]+)$/);
          const path = replay ? 'replay/' + replay[1] : '';
          if (path && validPath(path) && (!selection.path || path === selection.path) && (!selection.directory || path.slice(0, path.lastIndexOf('/')) === selection.directory)) {
            if (typeof cursor.value !== 'string') throw new Error('本地录像内容无效');
            const bytes = decodeBase64(cursor.value);
            if (bytes.length > 64 * 1024 * 1024) throw new Error('本地录像内容无效');
            files.push({path, bytes, size: bytes.length});
          }
          cursor.continue();
        } catch (error) {
          failed = error instanceof Error ? error : new Error('本地录像内容无效');
          transaction.abort();
        }
      };
      transaction.onerror = transaction.onabort = () => reject(failed ?? transaction.error ?? new Error('读取录像失败'));
      transaction.oncomplete = () => resolve(files);
    });
  } finally {database.close();}
}

/** Compatibility reader for Emscripten IDBFS v21. Runtime remains the sole writer.
 * A missing database is never created; an unknown schema fails without fallback. */
export function createReplayStorageReader(environment: () => {indexedDB: IDBFactory; keyRange: typeof IDBKeyRange}): ReplayStorageReader {
  async function read(product: ProductId, selection: ReplayStorageSelection = {}): Promise<StoredReplay[]> {
    const {game, database: databaseName, root, replayMount, flatReplayDirectory, validName, sharedExtensionSlot} = replayStorageLocation(product, selection.language);
    const extendedReplayName = game === 'th09' ? th09ReplayName : motionReplayName;
    const validPath = (path: string) => isReplayFilePath(path) && (!flatReplayDirectory || path.lastIndexOf('/') === 'replay'.length) && validName(path.slice(path.lastIndexOf('/') + 1));
    if (selection.path && !validPath(selection.path)) throw new Error('录像路径无效');
    if (selection.directory && !isTh09ReplayDirectory(selection.directory)) throw new Error('录像文件夹无效');
    const {indexedDB, keyRange} = environment();
    if (!indexedDB || !keyRange) throw new Error('浏览器无法读取本地录像存储');
    if (product === 'th128') {
      if (selection.directory && selection.directory !== 'replay') return [];
      const {readOwnedReplayFiles} = await import('../../../ports/th128/site/runtime/replay-file-bridge.mjs');
      return readOwnedReplayFiles(indexedDB, selection.path);
    }
    if (product === 'th128mp') {
      if (selection.directory && selection.directory !== 'replay') return [];
      const {readCoopReplayFiles} = await import('../../../ports/th128/site/runtime/coop-replay-shelf.mjs');
      return readCoopReplayFiles(indexedDB, selection.path);
    }
    if (game === 'thsss') return readThsssSaves(indexedDB, validPath, selection);
    const replayRoot = replayMount ?? root + '/replay';
    const physicalPath = (path: string) => replayRoot + path.slice('replay'.length);
    const database = await openIdbfsDatabase(indexedDB, replayMount ?? databaseName);
    if (!database) return [];
    try {
      return await new Promise<StoredReplay[]>((resolve, reject) => {
        const transaction = database.transaction('FILE_DATA', 'readonly'), store = transaction.objectStore('FILE_DATA');
        const records = new Map<string, IdBfsEntry>();
        // Limit downloads to their file/folder. List contents stay local to this
        // transaction and are released after the model extracts row metadata.
        const prefix = physicalPath(selection.directory ?? 'replay') + '/';
        const request = selection.path ? null : store.openCursor(keyRange.bound(prefix, prefix.slice(0, -1) + '0', false, true));
        if (selection.path) {
          const requested = physicalPath(selection.path);
          const physical = sharedExtensionSlot ? requested.replace(/\.rpyx$/i, '.rpy') : requested;
          for (const path of new Set([physical, requested, physical.replace(/\.rpyx?$/i, '.json')])) {
            const get = store.get(path); get.onsuccess = () => {if (get.result) records.set(path, get.result);};
          }
        } else if (request) request.onsuccess = () => {const cursor = request.result; if (cursor) {if (typeof cursor.key === 'string') records.set(cursor.key, cursor.value); cursor.continue();}};
        transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('读取录像失败'));
        transaction.oncomplete = () => {
          try {
            const files: StoredReplay[] = [];
            for (const [storedPath, entry] of records) {
              const relative = 'replay' + storedPath.slice(replayRoot.length);
              if (!storedPath.startsWith(replayRoot + '/') || !validPath(relative) || (entry.mode & 0xf000) !== 0x8000) continue;
              const bytes = idbfsBytes(entry.contents);
              if (!bytes || bytes.length > 64 * 1024 * 1024) throw new Error('本地录像内容无效');
              const path = product === 'th10mp' && relative.endsWith('.rpy') ? relative + 'x' : sharedExtensionSlot ? extendedReplayName(relative, bytes, Number(game.slice(2))) : relative;
              if (selection.path && path !== selection.path || selection.directory && path.slice(0, path.lastIndexOf('/')) !== selection.directory) continue;
              let match: Th09ReplayMatch | null = null;
              const sidecar = idbfsBytes(records.get(storedPath.replace(/\.rpyx?$/i, '.json'))?.contents);
              if (product === 'th09mp' && sidecar && sidecar.length <= 16384) {try {match = parseTh09ReplayMatch(JSON.parse(new TextDecoder().decode(sidecar)));} catch {}}
              const modifiedAt = Number(entry.timestamp);
              files.push({path, bytes, size: bytes.length, ...(Number.isFinite(modifiedAt) && modifiedAt > 0 && modifiedAt <= 8.64e15 ? {modifiedAt} : {}), ...(match ? {replayMatch: match} : {})});
            }
            resolve(files);
          } catch (error) {reject(error);}
        };
      });
    } finally {database.close();}
  }
  return {read, async list(product, selection = {}) {
    if (product === 'th128mp') {
      const {listCoopReplayFiles} = await import('../../../ports/th128/site/runtime/coop-replay-shelf.mjs');
      return listCoopReplayFiles(environment().indexedDB);
    }
    return (await read(product, selection)).map(({bytes: _bytes, ...row}) => row);
  }};
}
