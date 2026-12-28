interface StoredFile {path: string; size: number; bytes: Uint8Array}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 255;
  return out;
}

/** thsss persists user files in IndexedDB `thsss-saves`, not Emscripten IDBFS. */
export async function readThsssFiles(indexedDB: IDBFactory, accepts: (path: string) => boolean): Promise<StoredFile[]> {
  const database = await new Promise<IDBDatabase | null>((resolve, reject) => {
    let missing = false, settled = false;
    const request = indexedDB.open('thsss-saves');
    request.onupgradeneeded = event => {missing = event.oldVersion === 0; request.transaction?.abort();};
    request.onblocked = () => {settled = true; reject(new Error('本地存储被占用'));};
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
    return await new Promise<StoredFile[]>((resolve, reject) => {
      const transaction = database.transaction('files', 'readonly');
      const store = transaction.objectStore('files');
      const request = store.openCursor();
      const files: StoredFile[] = [];
      let failed: Error | null = null;
      request.onsuccess = () => {
        if (failed) return;
        const cursor = request.result;
        if (!cursor) return;
        try {
          const key = typeof cursor.key === 'string' ? cursor.key : '';
          const replay = key.match(/^Replay\/([^/]+)$/);
          const path = replay ? 'replay/' + replay[1] : ['Score.dat', 'Setting.INI', 'Log.txt'].includes(key) ? key : '';
          if (path && accepts(path)) {
            if (typeof cursor.value !== 'string' || cursor.value.length > Math.ceil(64 * 1024 * 1024 / 3) * 4) throw new Error('本地文件内容无效');
            const bytes = decodeBase64(cursor.value);
            if (bytes.length > 64 * 1024 * 1024) throw new Error('本地文件内容无效');
            files.push({path, bytes, size: bytes.length});
          }
          cursor.continue();
        } catch (error) {
          failed = error instanceof Error ? error : new Error('本地文件内容无效');
          transaction.abort();
        }
      };
      transaction.onerror = transaction.onabort = () => reject(failed ?? transaction.error ?? new Error('读取文件失败'));
      transaction.oncomplete = () => resolve(files);
    });
  } finally {database.close();}
}
