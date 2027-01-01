import { sha256Hex } from '../../src/launcher/sha256.mts';
import { CloudSaveRecoveryError, type SelectedCloudSave, downloadCloudSave } from './cloud-saves';
import { accountSession } from './account-session';
import { linkAbortSignals } from './abort-signals';
import { validLocalSaveNames } from './local-save-storage';
import type { RuntimeFileSession } from './runtime';

const maxArchiveBytes = 9 * 1024 * 1024,
  maxFileBytes = 4 * 1024 * 1024,
  maxTotalBytes = 8 * 1024 * 1024;
function ensureActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
}
function missingFile(error: unknown) {
  return !!error && typeof error === 'object' && 'errno' in error && error.errno === 44;
}

/** Validate names, sizes and every uncompressed SHA-256 before touching Runtime files. */
async function checkedArchive(
  snapshot: SelectedCloudSave,
  signal: AbortSignal,
  allowedFiles: readonly string[],
) {
  // The HTTP request stops listening to account changes once it returns
  // a Blob. Keep the original login bound through decoding and all hashes.
  const account = accountSession.getSnapshot();
  if (account.status !== 'member' || account.user.username.toLowerCase() !== snapshot.owner.toLowerCase())
    throw new DOMException('Account changed', 'AbortError');
  const scope = linkAbortSignals(signal, account.signal);
  try {
    const result = await downloadAndVerify(snapshot, scope.signal, allowedFiles);
    ensureActive(scope.signal);
    const current = accountSession.getSnapshot();
    if (current.status !== 'member' || current.signal !== account.signal ||
        (current.expiresAt !== undefined && current.expiresAt <= Date.now()))
      throw new DOMException('Account changed', 'AbortError');
    return result;
  } finally {scope.dispose();}
}

async function downloadAndVerify(
  snapshot: SelectedCloudSave,
  signal: AbortSignal,
  allowedFiles: readonly string[],
) {
  ensureActive(signal);
  validLocalSaveNames(allowedFiles);
  const allowed = new Set(allowedFiles);
  if (
    !snapshot.files.length ||
    snapshot.files.length > 6 ||
    snapshot.files.some(
      (file) => !allowed.has(file.name) || !Number.isSafeInteger(file.bytes) || file.bytes < 1 || file.bytes > maxFileBytes || !/^[a-f0-9]{64}$/.test(file.sha256),
    ) ||
    new Set(snapshot.files.map((file) => file.name)).size !== snapshot.files.length ||
    snapshot.files.reduce((sum, file) => sum + file.bytes, 0) > maxTotalBytes
  )
    throw new Error('Invalid cloud save manifest');
  const blob = await downloadCloudSave({...snapshot, signal});
  ensureActive(signal);
  if (blob.size > maxArchiveBytes) throw new Error('Cloud save archive too large');
  const raw = new Uint8Array(await blob.arrayBuffer());
  ensureActive(signal);
  const { unzipSync } = await import('fflate'),
    seen = new Set<string>();
  let total = 0;
  const archive = unzipSync(raw, {
    filter(info) {
      const file = snapshot.files.find((item) => item.name === info.name);
      if (
        !file ||
        !allowed.has(info.name) ||
        seen.has(info.name) ||
        info.originalSize !== file.bytes ||
        file.bytes > maxFileBytes ||
        info.name.endsWith('/')
      )
        throw new Error('Invalid cloud save archive');
      total += file.bytes;
      if (total > maxTotalBytes) throw new Error('Cloud save archive too large');
      seen.add(info.name);
      return true;
    },
  });
  if (seen.size !== snapshot.files.length || Object.keys(archive).length !== snapshot.files.length)
    throw new Error('Incomplete cloud save archive');
  for (const file of snapshot.files) {
    ensureActive(signal);
    const bytes = archive[file.name];
    if (!bytes || (await sha256Hex(bytes)) !== file.sha256) throw new Error('Cloud save checksum mismatch');
  }
  ensureActive(signal);
  return {blob, archive};
}

export async function readCloudSaveArchive(snapshot: SelectedCloudSave, signal: AbortSignal, allowedFiles: readonly string[]) {
  return (await checkedArchive(snapshot, signal, allowedFiles)).archive;
}

export async function exportCloudSave(snapshot: SelectedCloudSave, signal: AbortSignal) {
  // A listed archive can still be downloaded if this game no longer restores all its files.
  return (await checkedArchive(snapshot, signal, snapshot.files.map(file => file.name))).blob;
}

async function readFile(access: RuntimeFileSession, path: string): Promise<number[] | null> {
  try {
    const {bytes} = await access.send('read', {path});
    if (!Array.isArray(bytes) || !bytes.every(byte =>
      Number.isInteger(byte) && byte >= 0 && byte <= 255)) throw new Error('Invalid local save');
    return bytes;
  } catch (error) {
    if (missingFile(error)) return null;
    throw error;
  }
}

class SaveMismatch extends Error {}

async function verifyFile(access: RuntimeFileSession, path: string, expected: Uint8Array | number[] | undefined | null) {
  const bytes = await readFile(access, path);
  if (expected ? !bytes || bytes.length !== expected.length || expected.some((byte, index) => byte !== bytes[index])
    : bytes !== null) throw new SaveMismatch('Cloud save verification failed');
}

/** Replace the complete allowed save set and restore originals if any write or sync fails. */
export async function writeCloudSaveArchive(
  access: RuntimeFileSession,
  archive: Record<string, Uint8Array>,
  signal: AbortSignal,
  allowedFiles: readonly string[],
) {
  ensureActive(signal);
  validLocalSaveNames(allowedFiles);
  const allowed = new Set(allowedFiles),
    archiveNames = Object.keys(archive);
  if (!archiveNames.length || archiveNames.length > 6 || archiveNames.some(name =>
      !allowed.has(name) || !archive[name]?.byteLength || archive[name].byteLength > maxFileBytes) ||
      archiveNames.reduce((total, name) => total + archive[name].byteLength, 0) > maxTotalBytes)
    throw new Error('Invalid cloud save archive');
  const originals = new Map<string, number[] | null>();
  for (const name of allowedFiles) {
    ensureActive(signal);
    const bytes = await readFile(access, name);
    ensureActive(signal);
    originals.set(name, bytes ? [...bytes] : null);
  }
  const changes = allowedFiles.filter((name) => archive[name] || originals.get(name) !== null);
  const changed: string[] = [];
  try {
    for (const path of changes) {
      ensureActive(signal);
      changed.push(path);
      const bytes = archive[path];
      if (bytes) await access.send('write', { path, bytes: Array.from(bytes) });
      else await access.send('remove', { path });
      ensureActive(signal);
    }
    ensureActive(signal);
    await access.sync();
    ensureActive(signal);
    // Keep the originals until every replacement and deletion is visible.
    // An acknowledged sync alone cannot prove the requested files changed.
    for (const path of changes) {
      await verifyFile(access, path, archive[path]);
      ensureActive(signal);
    }
  } catch (error) {
    if (!changed.length) throw error;
    // A command can fail after changing bytes or before touching them.
    // Complete recovery even if the initiating comparison was cancelled.
    const failures: unknown[] = [error];
    for (const path of changed) {
      const bytes = originals.get(path);
      try {
        if (bytes) await access.send('write', {path, bytes: [...bytes]});
        else await access.send('remove', {path});
      } catch (failure) {
        if (bytes || !missingFile(failure)) failures.push(failure);
      }
    }
    let synced = true;
    try {
      await access.sync();
    } catch (failure) {
      failures.push(failure);
      synced = false;
    }
    // Without a successful sync, the in-memory view may differ from storage.
    let verified = synced, mismatch = false;
    for (const path of changed) {
      try {
        await verifyFile(access, path, originals.get(path));
      } catch (failure) {
        failures.push(failure);
        verified = false;
        if (synced && failure instanceof SaveMismatch) mismatch = true;
      }
    }
    if (!verified) {
      // Discard this in-memory view so a normal close cannot sync it again.
      try { await access.retire(); } catch (failure) { failures.push(failure); }
      throw new CloudSaveRecoveryError(failures, mismatch ? 'incomplete' : 'unverified', originals);
    }
    throw error;
  }
  ensureActive(signal);
  await access.retire();
}
