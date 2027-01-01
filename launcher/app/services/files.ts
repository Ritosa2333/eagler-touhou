import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, type ProductId} from '../../src/contracts/product-catalog.mts';
import * as replay from '../../src/launcher/replay-files.mts';
import {replayFilePolicy} from '../../src/launcher/replay-storage-policy.mts';
import {th09ReplayImportDirectory} from '../../src/launcher/th09-replay-match.mts';
import {parseTh09ReplayMatch, th09ReplayMetadataPath, type Th09ReplayMatch} from '../../../common/formats/th09-replay.mjs';
import type {RuntimeResponseMessage} from '../../src/contracts/runtime-protocol.mts';
import {RuntimeSessionSupersededError, type RuntimeService, type RuntimeFileSession} from './runtime';
import type {SettingsDecision, SettingsFileAction} from '../components/settings/types';
import {
  isCheckpointPath, isManagedPath, isTh10Score, managedFileLimit, maxHsobFileBytes,
  maxStoredFileBytes, type LocalFileSelection, type LocalManagedFile,
} from './local-save-storage';

export type ImportFileKind = 'save' | 'replay' | 'hint';
export interface ImportContext {
  /** Reject acquisition of a gameplay/startup Runtime owned by a newer accepted intent. */
  assertRuntimeOwnership(): void;
  /** Optional host presentation owner, captured before Replay queueing. */
  ownsPresentation?: () => boolean;
  complete(): void;
}
export interface FileActionsOptions {
  onSaveChanged?(product: ProductId): void;
  captureRead(product: ProductId): {
    language: string;
    isCurrent(): boolean;
    files(selection?: LocalFileSelection): Promise<LocalManagedFile[]>;
    replays(): Promise<LocalManagedFile[]>;
  };
  runtime: RuntimeService;
  prepareFiles(product: ProductId, options?: {retireRunning?: boolean; ownsPresentation?: () => boolean}): Promise<void>;
  /** Release only a temporary file Runtime, after its exclusive operation ends. */
  releasePrepared(product: ProductId): Promise<void>;
  translate(key: string, params?: Record<string, string | number>): string;
  confirm(decision: SettingsDecision): Promise<boolean>;
  pickFile(accept: string): Promise<File | null>;
  download(name: string, bytes: ArrayBuffer, mime: string): void;
  feedback: {toast(message: string): void; status(message: string): void; playerStatus(message: string): void};
  replayManager: {open(product: ProductId): Promise<void>; refresh(): Promise<void>; isOpen(): boolean; close(): void};
  /** Same queue used by the Replay manager's rename/delete actions. */
  replayMutations: replay.ReplayMutationQueue;
  /** Capture ownership, presentation and completion together before queueing.
   * Assertions guard native acquisition; presentation is passed through preparation
   * without cancelling file work. complete() runs only after successful import
   * retirement and the following Replay-manager update. */
  captureImportContext(product: ProductId): ImportContext;
}
const replaySelection = Symbol('replays');
const maxImportBytes = 128 * 1024 * 1024;
const maxReplayArchiveExpandedBytes = 128 * 1024 * 1024;
const maxSaveArchiveExpandedBytes = 256 * 1024 * 1024;
const isHsobSavePath = (path: string): boolean => path === 'config.dat' || /^Package_common_[A-Za-z0-9_-]+\.dat$/.test(path);
const supportsSaveArchive = (game: string): boolean => game === 'th15' || game === 'hsob';
function scoreReadOnly(product: ProductId): boolean {
  const storage = PRODUCT_GAMES[gameIdForProduct(product)].storage;
  return 'scoreReadOnly' in storage && storage.scoreReadOnly;
}
function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && !Array.isArray(error) && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error ?? '');
}
function copyBuffer(bytes: Uint8Array): ArrayBuffer {const copy = new Uint8Array(bytes.length); copy.set(bytes); return copy.buffer;}

/** Original main file flows. Native Runtime remains the only IDBFS writer. */
export function createFileActions(options: FileActionsOptions) {
  const {runtime, translate: t, feedback} = options;
  function bytes(response: RuntimeResponseMessage): number[] {
    if (!Array.isArray(response.bytes) || !response.bytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new Error(t('runtime.invalidFileContent'));
    return response.bytes as number[];
  }
  function listing(response: RuntimeResponseMessage): {path: string; size: number; replayMatch?: Th09ReplayMatch}[] {
    if (!Array.isArray(response.files)) throw new Error(t('runtime.invalidFileList'));
    return response.files.map(value => {
      if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' || !value.path) throw new Error(t('runtime.invalidFileEntry'));
      const match = 'replayMatch' in value ? parseTh09ReplayMatch(value.replayMatch) : null;
      return {path: value.path, size: Math.max(0, Number('size' in value ? value.size : 0) || 0), ...(match ? {replayMatch: match} : {})};
    });
  }
  function hints(product: ProductId): readonly string[] {
    const storage = PRODUCT_GAMES[gameIdForProduct(product)].storage;
    return 'hintFiles' in storage ? storage.hintFiles : [];
  }
  function importPolicy(product: ProductId) {
    const policy = replayFilePolicy(product);
    if (!policy.prefix) throw new Error(t('replay.unsupported'));
    return policy;
  }
  function sessionOptions(product: ProductId) {
    return {runtimeVariant: isMultiplayerProductId(product) ? 'multiplayer' as const : 'normal' as const};
  }
  const saveExtension = (product: ProductId) => '.' + PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile.split('.').at(-1)!.toLowerCase();
  const saveAccept = (product: ProductId) => saveExtension(product) + (supportsSaveArchive(gameIdForProduct(product)) ? ',.zip' : '');
  /** Pin the namespace and owner before asynchronous work. A reader never
   * prepares, retires, or releases another action's Runtime. */
  function captureRead(product: ProductId) {
    const initial = {...runtime.getSnapshot()}, source = options.captureRead(product);
    const game = gameIdForProduct(product), variant = sessionOptions(product);
    const matching = initial.game === game && initial.runtimeVariant === variant.runtimeVariant;
    function assertCurrent() {
      const now = runtime.getSnapshot();
      if (!source.isCurrent() || initial.epoch !== now.epoch || initial.launched !== now.launched ||
          initial.ready !== now.ready || initial.game !== now.game || initial.runtimeVariant !== now.runtimeVariant)
        throw new RuntimeSessionSupersededError();
    }
    async function read(selection?: LocalFileSelection | typeof replaySelection): Promise<LocalManagedFile[]> {
      assertCurrent();
      if (matching && !initial.ready && initial.epoch !== null) throw new RuntimeSessionSupersededError();
      if (!matching || !initial.ready) return selection === replaySelection ? source.replays() : source.files(selection);
      return runtime.withFileSession(game, async access => {
        await access.sync();
        assertCurrent();
        if (typeof selection === 'string') {
          const data = new Uint8Array(bytes(await access.send('read', {path: selection})));
          return [{path: selection, size: data.length, bytes: data}];
        }
        const result: LocalManagedFile[] = [];
        for (const file of listing(await access.send('list', {}))) {
          if (selection === replaySelection ? !replay.isReplayFilePath(file.path) : !isManagedPath(file.path)) continue;
          if (typeof selection === 'function' && !selection(file.path, file.size)) continue;
          if (!selection) result.push(file);
          else {
            assertCurrent();
            const data = new Uint8Array(bytes(await access.send('read', {path: file.path})));
            result.push({...file, size: data.length, bytes: data});
          }
        }
        return result;
      }, {...variant, readOnly: true, epoch: initial.epoch ?? undefined});
    }
    return {read, assertCurrent, isCurrent: source.isCurrent};
  }

  async function exportFiles(kind: 'save' | 'replay', product: ProductId): Promise<void> {
    const game = gameIdForProduct(product), source = captureRead(product);
    const label = t(kind === 'save' ? 'file.kind.save' : 'file.kind.replay');
    const score = PRODUCT_GAMES[game].storage.scoreFile;
    const missing = () => Object.assign(new Error(t('file.missingSavePrompt')), {errno: 44});
    feedback.toast(t('file.exportPreparing', {kind: label}));
    try {
      if (kind === 'save' && !supportsSaveArchive(game)) {
        const files = await source.read(score);
        source.assertCurrent();
        const selected = files.find(file => file.path === score);
        if (!selected) throw missing();
        if (!selected.bytes || selected.bytes.length > maxStoredFileBytes) throw Error(t('runtime.invalidFileContent'));
        options.download(selected.path, copyBuffer(selected.bytes), 'application/octet-stream');
      } else {
        const entries: Record<string, Uint8Array> = Object.create(null);
        let name: string;
        if (kind === 'save') {
          let total = 0;
          const checkSize = (path: string, size: number) => {
            const limit = managedFileLimit(product, path);
            total += size;
            if (size > limit || total > maxSaveArchiveExpandedBytes) throw Error(t('file.importArchiveExpandedTooLarge'));
          };
          const files = await source.read((path, size) => {
            if (game === 'hsob' ? !isHsobSavePath(path) : path !== score && !isCheckpointPath(path)) return false;
            checkSize(path, size);
            return true;
          });
          source.assertCurrent();
          total = 0;
          for (const file of files) {
            if (!file.bytes) throw Error(t('runtime.invalidFileContent'));
            checkSize(file.path, file.bytes.length);
            entries[file.path] = file.bytes;
          }
          if (!files.length || game === 'th15' && !entries[score]) throw missing();
          name = game === 'hsob' ? 'hsob-save.zip' : 'scoreth15.zip';
        } else {
          const stored = await source.read(replaySelection);
          source.assertCurrent();
          if (!stored.length) throw Error(t('file.noReplayToExport'));
          const seen = new Set<string>();
          for (const file of stored) {
            if (!file.bytes || !replay.isReplayFilePath(file.path)) throw Error(t('runtime.invalidFileContent'));
            const key = file.path.toLowerCase();
            if (seen.has(key)) throw Error(t('file.zipDuplicatePath'));
            seen.add(key);
            entries[file.path] = file.bytes;
            if (product === 'th09mp' && file.replayMatch) {
              entries[th09ReplayMetadataPath(file.path)] = new TextEncoder().encode(JSON.stringify(file.replayMatch));
            }
          }
          name = `${game}-replay-${new Date().toISOString().slice(0, 10)}.zip`;
        }
        const zip = await import('fflate');
        source.assertCurrent();
        options.download(name, copyBuffer(zip.zipSync(entries, {level: 1})), 'application/zip');
      }
      feedback.toast(t('file.exportDownloadStarted', {kind: label}));
      feedback.playerStatus(t('file.exported', {kind: label}));
    } catch (error) {
      source.assertCurrent();
      if (error instanceof RuntimeSessionSupersededError) throw error;
      const missingSave = kind === 'save' && error !== null && typeof error === 'object' && 'errno' in error && error.errno === 44;
      const missingReplay = kind === 'replay' && message(error) === t('file.noReplayToExport');
      if (missingSave && scoreReadOnly(product)) throw new Error(t('file.noScoreToExport'));
      if (missingSave || missingReplay) {
        if (await options.confirm({message: t(missingSave ? 'file.missingSavePrompt' : 'file.missingReplayPrompt'), confirmText: t('file.selectImport')})) {
          source.assertCurrent();
          const file = await options.pickFile(missingSave ? saveAccept(product) : replay.replayImportAcceptFor(product));
          source.assertCurrent();
          if (file) await importFile(missingSave ? 'save' : 'replay', file, product);
        }
        return;
      }
      feedback.toast(t('file.exportFailed', {kind: label, reason: message(error)}));
      throw error;
    }
  }
  type ImportEntry = {path: string; bytes: Uint8Array; replayMatch?: Th09ReplayMatch};
  function validateImport(product: ProductId, files: ImportEntry[]) {
    if (!files.length) throw new Error(t('file.importNoFiles'));
    if (new Set(files.map(item => item.path.toLowerCase())).size !== files.length) throw new Error(t('file.importDuplicatePaths'));
    if (files.some(item => !item.bytes.length)) throw new Error(t('file.emptyImport'));
    if (files.some(item => item.bytes.length > managedFileLimit(product, item.path))) throw new Error(t('file.importStoredTooLarge'));
  }
  async function matchesWrite(access: RuntimeFileSession, item: ImportEntry) {
    const actual = bytes(await access.send('read', {path: item.path}));
    return actual.length === item.bytes.length && item.bytes.every((byte, index) => byte === actual[index]);
  }
  async function verifyWrite(access: RuntimeFileSession, item: ImportEntry) {
    if (!await matchesWrite(access, item)) throw new Error(t('file.saveVerifyFailed'));
  }
  // A write can change the in-memory file before its durable commit fails.
  // Keep the previous bytes of just the affected paths under the same lock.
  async function replaceManagedFiles(access: RuntimeFileSession, product: ProductId, files: ImportEntry[],
    current: () => boolean, knownFiles?: {path: string; size: number}[]) {
    const entries = knownFiles ?? listing(await access.send('list', {}));
    const stored = new Map(entries.map(entry => [entry.path, entry.size]));
    const originals = new Map<string, Uint8Array>();
    let total = 0;
    for (const {path} of files) {
      const size = stored.get(path);
      if (size === undefined) continue;
      if (!Number.isSafeInteger(size) || size <= 0) throw new Error(t('runtime.invalidFileContent'));
      total += size;
      if (size > managedFileLimit(product, path) || total > maxSaveArchiveExpandedBytes)
        throw new Error(t('file.importArchiveExpandedTooLarge'));
      const data = bytes(await access.send('read', {path}));
      if (data.length !== size) throw new Error(t('runtime.invalidFileContent'));
      originals.set(path, new Uint8Array(data));
    }

    const attempted: string[] = [];
    try {
      for (const {path, bytes: data} of files) {
        if (!current()) throw new RuntimeSessionSupersededError();
        // FS.writeFile can succeed before the corresponding sync fails.
        attempted.push(path);
        await access.send('write', {path, bytes:Array.from(data)});
      }
      access = await access.restart({sync:false});
      for (const item of files) await verifyWrite(access, item);
      if (!current()) throw new RuntimeSessionSupersededError();
      return access;
    } catch (error) {
      if (!attempted.length) throw error;
      const failures: unknown[] = [];
      // A failed native validation or aborted IndexedDB commit can leave the
      // last file unchanged. Don't spend more quota rewriting such a file.
      const last = attempted.at(-1)!;
      for (const path of attempted.reverse()) {
        const original = originals.get(path);
        if (original && path === last) {
          try {
            if (await matchesWrite(access, {path, bytes:original})) continue;
          } catch (failure) {
            if (failure instanceof RuntimeSessionSupersededError) throw failure;
            // An unreadable target still needs its previous contents.
          }
        }
        try {
          if (original) await access.send('write', {path, bytes:Array.from(original)});
          else await access.send('remove', {path});
        } catch (failure) {
          if (failure instanceof RuntimeSessionSupersededError) throw failure;
          if (!original && failure && typeof failure === 'object' && 'errno' in failure && failure.errno === 44) continue;
          failures.push(failure);
        }
      }
      try {
        access = await access.restart();
        const restored = new Set(listing(await access.send('list', {})).map(entry => entry.path));
        for (const path of attempted) {
          const original = originals.get(path);
          if (original) await verifyWrite(access, {path, bytes:original});
          else if (restored.has(path)) throw new Error(t('file.saveVerifyFailed'));
        }
      } catch (failure) {failures.push(failure);}
      if (failures.length) throw new AggregateError([error, ...failures],
        [message(error), t('file.saveVerifyFailed'), ...failures.map(message)].join('\n'), {cause:error});
      throw error;
    }
  }
  async function appendReplays(access: RuntimeFileSession, files: ImportEntry[]) {
    const written: ImportEntry[] = [];
    try {
      for (const item of files) {
        await access.send('write', {path: item.path, bytes: Array.from(item.bytes), ...(item.replayMatch ? {replayMatch: item.replayMatch} : {})});
        written.push(item);
      }
    } catch (error) {
      if (!written.length || error instanceof RuntimeSessionSupersededError) throw error;
      // The native parser can reject a later ZIP member. Replay names were
      // reserved as fresh under this lock. Keep the viewer and any competing
      // destination intact, including the write that was never acknowledged.
      const failures: unknown[] = [];
      for (const item of written.reverse()) {
        try {
          if (await matchesWrite(access, item)) await access.send('remove', {path: item.path});
        } catch (failure) {
          if (failure instanceof RuntimeSessionSupersededError) throw failure;
          failures.push(failure);
        }
      }
      if (failures.length) throw new AggregateError([error, ...failures],
        [message(error), t('replay.deleteFailed', {reason: failures.map(message).join('\n')})].join('\n'), {cause: error});
      throw error;
    }
  }
  // Finish validation before closing a running game. Replay names are
  // allocated later under the exclusive file lock.
  async function readImport(kind: 'save' | 'hint', file: File, product: ProductId, scorePath?: string) {
    const game = gameIdForProduct(product), lowerName = file.name.toLowerCase();
    let files: ImportEntry[];
    if (kind === 'save' && lowerName.endsWith(saveExtension(product))) {
      const path = scorePath ?? PRODUCT_GAMES[game].storage.scoreFile;
      if (file.size > managedFileLimit(product, path)) throw new Error(t('file.importStoredTooLarge'));
      files = [{path, bytes: new Uint8Array(await file.arrayBuffer())}];
    } else if (kind === 'save' && supportsSaveArchive(game) && lowerName.endsWith('.zip')) {
      const zip = await import('fflate'), seen = new Set<string>();let expanded = 0;
      const archive = zip.unzipSync(new Uint8Array(await file.arrayBuffer()), {filter(info) {
        const path = info.name;if (path.endsWith('/')) return false;
        if (!replay.isSafeReplayArchivePath(path)) throw new Error(t('file.zipUnsafePath'));
        const target = path.toLowerCase();
        if (seen.has(target)) throw new Error(t('file.zipDuplicatePath'));seen.add(target);
        if (game === 'hsob' ? !isHsobSavePath(path) : target !== 'scoreth15.dat' && !isCheckpointPath(target)) return false;
        const limit = managedFileLimit(product, target);
        if (!Number.isSafeInteger(info.originalSize) || info.originalSize < 0 || info.originalSize > limit) throw new Error(t('file.importStoredTooLarge'));
        expanded += info.originalSize;if (expanded > maxSaveArchiveExpandedBytes) throw new Error(t('file.importArchiveExpandedTooLarge'));
        return true;
      }});
      files = Object.entries(archive).map(([path, bytes]) => ({path: game === 'hsob' ? path : path.toLowerCase(), bytes}));
    } else if (kind === 'hint' && lowerName.endsWith('.txt') && hints(product).length) {
      if (file.size > 16 * 1024 * 1024) throw new Error(t('file.hintTooLarge'));
      files = [{path: hints(product)[0]!, bytes: new Uint8Array(await file.arrayBuffer())}];
    } else throw new Error(t(kind === 'save' ? 'file.chooseSave' : 'file.chooseHint'));
    validateImport(product, files);
    return files;
  }
  async function importExclusive(kind: ImportFileKind, file: File, product: ProductId, context: ImportContext, scorePath?: string): Promise<void> {
    const game = gameIdForProduct(product);
    if (!file.size) throw new Error(t('file.emptyImport'));
    if (file.size > maxImportBytes) throw new Error(t('file.importTooLarge'));
    const source = captureRead(product);
    if (kind === 'replay' && !replay.isReplayImportFileName(file.name, product)) {
      throw new Error(t(game === 'hsob' ? 'replay.hsobImport' : 'file.chooseReplay'));
    }
    const prepared = kind === 'replay' ? null : await readImport(kind, file, product, scorePath);
    if (prepared) source.assertCurrent();
    // A queued import cannot consume a newer Player's Runtime while retaining an
    // older presentation callback. Check before preparation can close an owner,
    // and again after its acquisition await, immediately before the file lock.
    context.assertRuntimeOwnership();
    await options.prepareFiles(product, {retireRunning: kind !== 'replay', ...(context.ownsPresentation ? {ownsPresentation: context.ownsPresentation} : {})});
    context.assertRuntimeOwnership();
    if (prepared && !source.isCurrent()) {
      await options.releasePrepared(product);
      throw new RuntimeSessionSupersededError();
    }
    const keepViewer = kind === 'replay' && runtime.getSnapshot().launched &&
      runtime.getLauncherControlContext?.()?.options.replayViewer === true;
    feedback.playerStatus(t('file.importing'));
    let count = 0;
    await runtime.withFileSession(gameIdForProduct(product), async initial => {
      let access: RuntimeFileSession = initial;
      let files: ImportEntry[];
      const lowerName = file.name.toLowerCase();
      if (prepared) files = prepared;
      else if (!lowerName.endsWith('.zip')) {
        const existing = listing(await access.send('list', {})).map(item => item.path);
        const {prefix, sharedExtensionSlot} = importPolicy(product);
        const name = replay.allocateReplayName(prefix, existing, file.name, sharedExtensionSlot);
        if (!name) throw new Error(t('file.replaySlotsExhausted'));
        files = [{path: `replay/${name}`, bytes: new Uint8Array(await file.arrayBuffer())}];
      } else {
        const zip = await import('fflate');
        const {prefix, sharedExtensionSlot, folders} = importPolicy(product);
        const guard = replay.createReplayArchiveExtractionGuard({maxFileBytes: game === 'hsob' ? maxHsobFileBytes : maxStoredFileBytes, maxExpandedBytes: maxReplayArchiveExpandedBytes, matchMetadata: product === 'th09mp', prefix, product});
        let archive: Record<string, Uint8Array>;
        try {archive = zip.unzipSync(new Uint8Array(await file.arrayBuffer()), {filter: guard.filter});}
        catch (error) {
          if (error instanceof replay.ReplayArchiveScanError) throw new Error(t(error.reason === 'unsafe-path' ? 'file.zipUnsafePath' : error.reason === 'duplicate-path' ? 'file.zipDuplicatePath' : error.reason === 'file-too-large' ? 'file.importStoredTooLarge' : 'file.importArchiveExpandedTooLarge'));
          throw error;
        }
        const existing = listing(await access.send('list', {})).map(item => item.path);
        const plan = replay.planReplayArchiveImport(prefix, guard.paths, existing, sharedExtensionSlot, folders ? th09ReplayImportDirectory : undefined, product);
        if (!plan.ok) throw new Error(t({
          'unsafe-path': 'file.zipUnsafePath', 'duplicate-path': 'file.zipDuplicatePath',
          'unsupported-format': 'file.chooseReplay', 'slots-exhausted': 'file.replaySlotsExhausted',
        }[plan.reason]));
        // TH09 folds the file name while preserving the spelling of its match folder.
        const matchKey = (path: string) => path.replace(/[^/]+$/, name => name.toLowerCase());
        const sidecars = product === 'th09mp' ? new Map(Object.entries(archive)
          .filter(([path]) => /\.json$/i.test(path)).map(([path, bytes]) => [matchKey(path), bytes])) : null;
        files = plan.entries.map(entry => {
          let replayMatch: Th09ReplayMatch | null = null;
          const metadata = sidecars?.get(matchKey(th09ReplayMetadataPath(entry.sourcePath)));
          if (metadata) {
            try {replayMatch = parseTh09ReplayMatch(JSON.parse(new TextDecoder().decode(metadata)));} catch {}
          }
          return {path: entry.targetPath, bytes: archive[entry.sourcePath], ...(replayMatch ? {replayMatch} : {})};
        });
      }
      if (!prepared) validateImport(product, files);
      else if (!source.isCurrent()) throw new RuntimeSessionSupersededError();
      if (kind === 'replay') {
        if (files.some(({bytes}) => !replay.matchesReplayFormat(game, bytes))) throw new Error(t('runtime.invalidFileContent'));
        await appendReplays(access, files);
      } else {
        access = await replaceManagedFiles(access, product, files, source.isCurrent);
      }
      count = files.length;
      if (!keepViewer) await access.retire();
    }, {...sessionOptions(product), replayMutation: kind === 'replay'});
    if (kind === 'replay' && options.replayManager.isOpen()) await options.replayManager.refresh();
    else if (options.replayManager.isOpen()) options.replayManager.close();
    if (kind === 'save') options.onSaveChanged?.(product);
    context.complete();
    const imported = keepViewer ? 'file.replayImported' : 'file.importedRestart';
    feedback.toast(t(imported, {count}));
    feedback.status(t(imported, {count}));
    if (keepViewer) feedback.playerStatus('');
  }
  function importFile(kind: ImportFileKind, file: File, product: ProductId): Promise<void> {
    if (kind === 'save' && scoreReadOnly(product)) return Promise.reject(new Error(t('file.scoreReadOnly')));
    const context = options.captureImportContext(product);
    return kind === 'replay' ? options.replayMutations.run(() => importExclusive(kind, file, product, context)) : importExclusive(kind, file, product, context);
  }
  async function deleteHint(product: ProductId): Promise<void> {
    const paths = hints(product);
    if (!paths.length) return;
    await options.prepareFiles(product, {retireRunning: true});
    try {
      await runtime.withFileSession(gameIdForProduct(product), async access => {
        const stored = listing(await access.send('list', {})).map(file => file.path);
        for (const path of paths) if (stored.includes(path)) await access.send('remove', {path});
        const reopened = await access.restart({sync: false});
        const remaining = listing(await reopened.send('list', {})).map(file => file.path);
        if (paths.some(path => remaining.includes(path))) throw new Error(t('file.hintDeleteVerifyFailed'));
        feedback.toast(t('file.hintDeleted')); feedback.status(t('file.hintDeleted'));
      }, sessionOptions(product));
    } finally {await options.releasePrepared(product);}
  }
  async function run(action: SettingsFileAction, product: ProductId): Promise<void> {
    try {
      if (action === 'manage-replay') await options.replayManager.open(product);
      else if (action === 'delete-hint') await deleteHint(product);
      else if (action === 'export-save' || action === 'export-replay') await exportFiles(action === 'export-save' ? 'save' : 'replay', product);
      else {
        const kind = action === 'import-save' ? 'save' : 'hint';
        if (kind === 'save' && scoreReadOnly(product)) throw new Error(t('file.scoreReadOnly'));
        const source = captureRead(product);
        if (kind === 'save' && !await options.confirm({message: t('file.importSaveOverwrite'), confirmText: t('file.continueImport'), tone: 'danger'})) return;
        source.assertCurrent();
        const file = await options.pickFile(kind === 'hint' ? '.txt' : saveAccept(product));
        source.assertCurrent();
        if (file) await importFile(kind, file, product);
      }
    } catch (error) {
      if (error instanceof RuntimeSessionSupersededError) return;
      const reason = message(error);
      feedback.playerStatus(reason); feedback.status(t('status.errorReason', {reason})); feedback.toast(t('status.errorReason', {reason}));
    }
  }
  async function manage(product:ProductId,action:'list'|'download'|'import'|'delete',path?:string) {
    if(action==='delete' && path===PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile && scoreReadOnly(product))throw Error(t('file.scoreReadOnly'));
    const validatePath=()=>{if(path && (path.length>128 || path.startsWith('/') || path.includes('\\') || path.split('/').some(part=>!part||part==='.'||part==='..')))throw Error(t('runtime.invalidFileEntry'));};
    validatePath();
    if (action === 'list' || action === 'download') {
      const source = captureRead(product);
      if (action === 'download' && (!path || !isManagedPath(path))) throw Error(t('runtime.invalidFileEntry'));
      try {
        const stored = await source.read(action === 'download' ? path : undefined);
        source.assertCurrent();
        if (action === 'download') {
          const file = stored.find(file => file.path === path);
          if (!file?.bytes) throw Error(t('runtime.invalidFileEntry'));
          if (file.bytes.length > managedFileLimit(product, file.path)) throw Error(t('file.importTooLarge'));
          options.download(file.path.split('/').at(-1)!, copyBuffer(file.bytes), 'application/octet-stream');
        }
        return stored.map(({path, size}) => ({path, size}));
      } catch (error) {
        source.assertCurrent();
        throw error;
      }
    }
    const source = captureRead(product);
    const isScore = (name: string) => gameIdForProduct(product) === 'th10'
      ? isTh10Score(name) : name === PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile;
    let item: ImportEntry | undefined;
    if (action === 'import') {
      const file = await options.pickFile('.dat,.cfg,.ini,.bin,.txt,.json');
      source.assertCurrent();
      if (!file) return [];
      path = file.name;
      validatePath();
      if (!isManagedPath(path)) throw Error(t('runtime.invalidFileEntry'));
      if (!file.size || file.size > managedFileLimit(product, path)) throw Error(t('file.importTooLarge'));
      if (isScore(path)) {
        if (scoreReadOnly(product)) throw Error(t('file.scoreReadOnly'));
        await importExclusive('save', file, product, options.captureImportContext(product), path);
        return [];
      }
      item = {path, bytes:new Uint8Array(await file.arrayBuffer())};
      source.assertCurrent();
    }
    await options.prepareFiles(product,{retireRunning:true});
    try {
      if (!source.isCurrent()) throw new RuntimeSessionSupersededError();
      return await runtime.withFileSession(gameIdForProduct(product),async access=>{
        await access.sync();
        const stored = listing(await access.send('list', {})).filter(entry => isManagedPath(entry.path));
        if (!source.isCurrent()) throw new RuntimeSessionSupersededError();
        if (action === 'delete') {
          if (!path || !stored.some(entry => entry.path === path)) throw Error(t('runtime.invalidFileEntry'));
          await access.send('remove', {path});
          const reopened = await access.restart({sync:false});
          if (listing(await reopened.send('list', {})).some(entry => entry.path === path)) throw Error(t('runtime.invalidFileEntry'));
          if (isScore(path)) options.onSaveChanged?.(product);
        } else if (item) {
          await replaceManagedFiles(access, product, [item], source.isCurrent, stored);
        }
        return stored;
      },sessionOptions(product));
    } finally {await options.releasePrepared(product);}
  }
  return {run, importFile,manage};
}
