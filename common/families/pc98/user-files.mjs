// Keep the runtime's existing IDBFS v21 namespace and record layout.
const records = 'FILE_DATA';
const replayPrefix = 'replay/';
const replayPath = path => /^replay\//i.test(path);
const maxBytes = 64 * 1024 * 1024;

function openDatabase(root, createDirectories) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(root, 21);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (blocked) return request.transaction.abort();
      if (request.result.objectStoreNames.contains(records)) return;
      const files = request.result.createObjectStore(records);
      files.createIndex('timestamp', 'timestamp', {unique:false});
      // A separate IDBFS mount already owns its root and needs no subdirectory.
      if (createDirectories) for (const path of [root, root + '/replay'])
        files.put({mode:16877, timestamp:new Date()}, path);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(Error('请关闭旧的游戏文件管理页面')); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function readFiles(db, prefix, userPath, split) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(records);
    const cursor = tx.objectStore(records).openCursor();
    const entries = [];
    const root = db.name + '/';
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      if (typeof item.key === 'string' && item.key.startsWith(root) && (item.value?.mode & 0xf000) === 0x8000) {
        const path = prefix + item.key.slice(root.length);
        try {
          const data = item.value.contents;
          if (userPath(path) === path && (!split || Boolean(prefix) === replayPath(path)) &&
              (ArrayBuffer.isView(data) || data instanceof ArrayBuffer || Array.isArray(data)))
            entries.push([path, new Uint8Array(data)]);
        } catch { /* A game's private files outside the allowlist stay in its database. */ }
      }
      item.continue();
    };
    tx.oncomplete = () => resolve(entries);
    tx.onabort = () => reject(tx.error ?? Error('用户文件读取中断'));
  });
}

function mutate(db, key, bytes, exclusive) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(records, 'readwrite');
    const files = tx.objectStore(records);
    if (bytes === null) files.delete(key);
    else {
      const entry = {mode:33188, timestamp:new Date(), contents:bytes};
      if (exclusive) files.add(entry, key);
      else files.put(entry, key);
    }
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? Error('用户文件写入中断'));
  });
}

export function createUserFiles({root, replayRoot = root, saves, replayExtension, validateReplay}) {
  const split = root !== replayRoot;
  const roots = [root, root + 'mp'];
  const replayRoots = [replayRoot, replayRoot + 'mp'];
  function userPath(value) {
    if (typeof value !== 'string') throw Error('用户文件路径无效');
    const base = roots.find(name => value.startsWith(name + '/'));
    const mount = split && replayRoots.find(name => value.startsWith(name + '/'));
    const path = base ? value.slice(base.length + 1) : mount ? replayPrefix + value.slice(mount.length + 1) : value;
    if (saves.includes(path)) return path;
    if (path.length > 207 || path.includes('..') || !path.toLowerCase().endsWith(replayExtension) ||
        !/^replay\/[A-Za-z0-9_(). -]+$/i.test(path.slice(0, -replayExtension.length))) throw Error('不允许访问此文件');
    return split ? replayPrefix + path.slice(replayPrefix.length) : path;
  }

  async function openUserFiles({multiplayer = false, populate = true} = {}) {
    const index = multiplayer ? 1 : 0;
    const db = await openDatabase(roots[index], !split);
    let replays = db;
    const memory = new Map();
    // A refresh reads both mounts. A write to the first one can finish before
    // the second cursor and would be lost from the map when refresh publishes.
    let pending = Promise.resolve();
    let stale = false;
    function enqueue(operation) {
      const task = pending.then(operation);
      pending = task.catch(() => {});
      return task;
    }
    function close() { db.close(); if (replays !== db) replays.close(); }
    async function refresh() {
      const loads = [readFiles(db, '', userPath, split)];
      if (split) loads.push(readFiles(replays, replayPrefix, userPath, split));
      const results = await Promise.all(loads);
      memory.clear();
      for (const entries of results) for (const [path, bytes] of entries) memory.set(path, bytes);
      stale = false;
    }
    async function update(name, bytes, exclusive = false) {
      const path = userPath(name);
      const separate = split && replayPath(path);
      const target = separate ? replays : db;
      const key = target.name + '/' + (separate ? path.slice(replayPrefix.length) : path);
      try { await mutate(target, key, bytes, exclusive); }
      catch (error) {
        if (!exclusive || error?.name !== 'ConstraintError') throw error;
        // Another writer may have taken an unlisted name. The next import
        // plans its destinations from list, even when the viewer stays open.
        stale = true;
        throw Error('录像文件已存在');
      }
      if (bytes === null) memory.delete(path);
      else memory.set(path, bytes);
    }
    try {
      if (split) replays = await openDatabase(replayRoots[index], false);
      if (populate) await refresh();
    } catch (error) { close(); throw error; }
    return {
      userPath, memory, multiplayer,
      refresh: () => enqueue(refresh),
      list: () => enqueue(async () => {
        if (stale) await refresh();
        return [...memory].map(([path, bytes]) => ({path, size:bytes.byteLength}));
      }),
      close: () => pending.then(close),
      async write(name, value, {exclusive = false} = {}) {
        const bytes = new Uint8Array(value);
        if (!bytes.length || bytes.length > maxBytes) throw Error('用户文件大小无效');
        await enqueue(() => update(name, bytes, exclusive));
      },
      remove: name => enqueue(() => update(name, null)),
    };
  }
  async function manageFiles(store, message, canWrite) {
    if (message.command === 'sync') return {};
    if (message.command === 'list') return {files:await store.list()};
    const path = store.userPath(message.path);
    if (message.command === 'read') {
      const bytes = store.memory.get(path);
      if (!bytes) throw Error('文件不存在');
      return {bytes:Array.from(bytes)};
    }
    if (canWrite && !canWrite(path)) throw Error('请退出游戏后管理文件');
    if (message.command === 'remove') { await store.remove(path); return {}; }
    if (message.command !== 'write') throw Error('用户文件操作无效');
    const data = message.bytes;
    if (!Array.isArray(data)) throw Error('用户文件字节无效');
    if (!data.length || data.length > maxBytes) throw Error('用户文件大小无效');
    for (const byte of data) if (!Number.isInteger(byte) || byte < 0 || byte > 255) throw Error('用户文件字节无效');
    const bytes = new Uint8Array(data);
    if (replayPath(path)) {
      if (!validateReplay) throw Error('未启用录像导入');
      await validateReplay(bytes, store.multiplayer);
    }
    await store.write(path, bytes, {exclusive:replayPath(path)});
    return {};
  }
  function canWriteInViewer(path, options) {
    return path.startsWith(replayPrefix) && options.replayViewer === true &&
      !options.netplayMode && !options.netplayUrl && !options.netplaySpectator && !options.multiplayerPreflight;
  }
  return {userPath, openUserFiles, manageFiles, canWriteInViewer};
}
