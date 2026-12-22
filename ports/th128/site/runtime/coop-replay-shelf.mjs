export const COOP_REPLAY_DATABASE = 'th128-multiplayer-replay-shelf-v1';

export function replayRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function coopReplayPath(row) {
  if (row.path != null) return row.path;
  const prefix = Number.isInteger(row.slot)
    ? `No.${String(row.slot + 1).padStart(2, '0')}-${row.core.slice(0, 8)}-${row.resource.slice(0, 8)}`
    : row.id.slice(0, 12);
  return `replay/${prefix}-${row.name}`;
}

export function coopReplayFileName(path) {
  const name = typeof path === 'string' && path.startsWith('replay/') ? path.slice(7) : '';
  if (!/^[a-z0-9_(). -]{1,192}\.th128mp$/i.test(name) || name.includes('..')) {
    throw new Error('Invalid multiplayer replay path');
  }
  return name;
}

async function readCoopReplayEntries(indexedDB, path) {
  if (path !== undefined) coopReplayFileName(path);
  if (!(await indexedDB.databases()).some(row => row.name === COOP_REPLAY_DATABASE)) return [];

  const database = await replayRequest(indexedDB.open(COOP_REPLAY_DATABASE, 1));
  try {
    const transaction = database.transaction(['slots', 'tapes']);
    const rows = await replayRequest(transaction.objectStore('slots').getAll());
    const selected = path ? rows.filter(row => coopReplayPath(row) === path) : rows;
    const tapes = transaction.objectStore('tapes');
    const files = await Promise.all(selected.map(row => replayRequest(tapes.get(row.id))));
    return files.flatMap((file, index) => file instanceof Blob ? [{
      file, path: coopReplayPath(selected[index]), size: file.size, modifiedAt: selected[index].savedAt,
    }] : []);
  } finally {
    database.close();
  }
}

export async function listCoopReplayFiles(indexedDB) {
  return (await readCoopReplayEntries(indexedDB)).map(({file, ...row}) => row);
}

export async function readCoopReplayFiles(indexedDB, path) {
  const entries = await readCoopReplayEntries(indexedDB, path);
  return Promise.all(entries.map(async ({file, ...row}) => ({...row, bytes: new Uint8Array(await file.arrayBuffer())})));
}
