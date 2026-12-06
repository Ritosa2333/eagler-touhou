import {downloadFailureDetail} from '../services/network-failure';
import {originalGameFileAccept} from '../services/browser-ports';
import {gameIdForProduct, type ProductId} from '../../src/contracts/product-catalog.mts';
import {createGameDataContinuation, gameDataContinuationMatches, type GameDataContinuation} from '../../src/launcher/launcher-lifecycle.mts';
import type {Translate} from '../i18n';
import {isGameDataAcquisitionFailure} from '../services/game-data-acquisition';
import {preparationErrorText, type PackageAcquisition} from '../services/package-acquisition';

export interface GameDataImportContext {
  product: ProductId;
  roomCode: string | null;
  replayViewer: boolean;
  runtimeReady: boolean;
  runtimeEpoch: number | null;
  launched: boolean;
  playerOpen: boolean;
  importServer: boolean;
  /** Already validated Host fallback; no URL is invented by this model. */
  fallback: {url: string; hint?: string} | null;
}
export interface GameDataImportAttempt {
  id: number;
  firstByte: boolean;
  downloadComplete: boolean;
  unlocked: boolean;
  dialogDismissed: boolean;
  importFlow: boolean;
  manual: boolean;
  continuation?: GameDataContinuation;
}
type ImportFile = Blob & {name?: string};

export interface GameDataImportSnapshot {
  attempt: Readonly<GameDataImportAttempt> | null;
  importOpen: boolean;
  linkOpen: boolean;
  busy: boolean;
  busyText: string;
  passwordRequired: boolean;
  reason: string;
  fileAccept: string;
  fallback: Readonly<{url: string; hint?: string}> | null;
  /** Main openGameDataImportWindow / transferDownload presentation event. */
  presentationRevision: number;
  revision: number;
}
export interface GameDataRoomImportHandle {
  markImporting(): void;
  /** No effect if this room/preparation is no longer the current importing one. */
  cancelIfImporting(): void;
  /** Resumes the original room preparation, not gameplay. */
  resume(): Promise<void>;
}
export interface GameDataImportPorts {
  openInstallation?(reason: string): void;
  pickFile(options: {accept: string}): Promise<ImportFile | null>;
  pickFiles?(options: {accept: string}): Promise<readonly ImportFile[]>;
  closePlayer(): Promise<boolean>;
  resetUnlaunchedRuntime(): void | Promise<void>;
  /** Captures the interrupted launch owner before installation waits. */
  captureUnlaunchedRuntimeReset?(): (expectedEpoch: number) => void | Promise<void>;
  openPlayer(product: ProductId): void;
  /** Internal configured launch, with its own failure presentation. Does not
   * repeat the launcher click's warnings or automatic fullscreen request. */
  launchConfigured(): Promise<void>;
  feedback: {status(message: string): void; playerStatus(message: string): void; toast(message: string): void};
  roomPreparationForImport?(continuation: GameDataContinuation | undefined): GameDataRoomImportHandle | null;
  /** The document's existing blocking-operation owner supplies cancellation.
   * This model never creates another network tracker or native Runtime owner. */
  beginBlockingDownload(options: {label: string; onCancel(): Promise<void>}): {finish(): void; cancel(): Promise<void>};
  onActivityChange?(): void;
  packageInstalled?(context: Extract<GameDataContinuation, {kind: 'launch'}>): void;
  /** Main unlockGameDataImport keeps existing metrics but reveals GAME DATA. */
  showGameDataTransfer?(): void;
}
export interface GameDataImportTimers {
  setTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
}
export interface BeginManualGameDataImport {
  reason?: string;
  kind?: 'install-only' | 'launch';
  continuation?: GameDataContinuation;
  useReasonVerbatim?: boolean;
}

/** Main 1588–1605, 3318–3488 and 9643–9740. Plain document-lived model:
 * no DOM, route mutation, permissions, Runtime transport, or private store. */
export function createGameDataImportModel({acquisition, translate: t, getContext, ports,
  timers = {setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis)}}: {
  acquisition: Pick<PackageAcquisition, 'importPackage'> & Partial<Pick<PackageAcquisition, 'originalFileNames' | 'importFiles'>>;
  translate: Translate;
  getContext(): GameDataImportContext;
  ports: GameDataImportPorts;
  timers?: GameDataImportTimers;
}) {
  const listeners = new Set<() => void>();
  let disposed = false, serial = 0, revision = 0, presentationRevision = 0, attempt: GameDataImportAttempt | null = null;
  let startTimer: ReturnType<typeof setTimeout> | null = null, completeTimer: ReturnType<typeof setTimeout> | null = null;
  let blocking: ReturnType<GameDataImportPorts['beginBlockingDownload']> | null = null;
  let conversion: AbortController | null = null;
  let lockedFiles: readonly ImportFile[] | null = null;
  const originalFiles = () => acquisition.originalFileNames?.(gameIdForProduct(getContext().product)) ?? [];
  const isThkkd = () => gameIdForProduct(getContext().product) === 'thkkd';
  let importOpen = false, linkOpen = false, busy = false, busyText = '', reason = '';
  let snapshot: GameDataImportSnapshot;
  function publish() {
    if (disposed) return;
    const fallback = getContext().fallback;
    snapshot = Object.freeze({attempt: attempt ? Object.freeze({...attempt}) : null,
      importOpen, linkOpen, busy, busyText, passwordRequired: lockedFiles !== null, reason,
      fileAccept:isThkkd()?'.dxa,.zip,application/zip':'.zip,.rar,.7z,.dat,.data,.wav,.ogg,.ttc,.otf',
      fallback: fallback ? Object.freeze({...fallback}) : null, presentationRevision, revision: ++revision});
    for (const listener of listeners) listener();
    ports.onActivityChange?.();
  }
  function clearTimers() {
    if (startTimer !== null) timers.clearTimeout(startTimer);
    if (completeTimer !== null) timers.clearTimeout(completeTimer);
    startTimer = null; completeTimer = null;
  }
  function clear() {
    clearTimers(); const owned = blocking; blocking = null; owned?.finish();
    conversion?.abort(); conversion = null;
    lockedFiles = null;
    attempt = null; importOpen = false; linkOpen = false; busy = false; publish();
  }
  function capture(kind: 'install-only' | 'launch') {return createGameDataContinuation({kind, ...getContext()});}
  function available() {return !disposed && !!attempt?.unlocked && !getContext().runtimeReady;}
  function openImport() {
    if (!available()) return;
    if (ports.openInstallation) {attempt!.dialogDismissed=false;importOpen=true;presentationRevision++;ports.openInstallation(reason);publish();return;}
    attempt!.dialogDismissed = false; importOpen = true; presentationRevision++; publish();
  }
  function fallbackReason(value: string) {return isThkkd()?value+'\n'+t('package.thkkdImportHint'):t(getContext().importServer ? 'package.importServerOnly' : 'package.fallbackWaitOrImport', {reason: value});}
  function beginManual(options: BeginManualGameDataImport = {}) {
    if (disposed) return;
    clear();
    attempt = {id: ++serial, firstByte: false, downloadComplete: false, unlocked: true, dialogDismissed: false,
      importFlow: true, manual: true, continuation: options.continuation ?? capture(options.kind ?? 'install-only')};
    const value = options.reason ?? t('package.manualCancelledReason');
    reason = options.useReasonVerbatim ? value : t('package.manualImportReason', {reason: value});
    if (available()) openImport(); else publish();
  }
  function beginImportRequired(value = t('package.noLaunchableLocal')) {
    if (disposed) return;
    clear(); attempt = {id: ++serial, firstByte: false, downloadComplete: false, unlocked: true, dialogDismissed: false,
      importFlow: true, manual: false, continuation: capture('launch')};
    reason = fallbackReason(value); if (available()) openImport(); else publish();
  }
  function unlock(value: string) {
    if (!attempt || disposed || getContext().runtimeReady || attempt.id !== serial) return;
    const first = !attempt.unlocked; attempt.unlocked = true; reason = fallbackReason(value);
    ports.showGameDataTransfer?.();
    if (first && !attempt.dialogDismissed) openImport();
    else publish();
  }
  async function closeOrReset() {
    if (getContext().playerOpen) return ports.closePlayer();
    await ports.resetUnlaunchedRuntime();
    return true;
  }
  async function cancelledDirectDownload() {
    if (disposed) return;
    const continuation = capture('launch');
    if (!await closeOrReset() || disposed || !gameDataContinuationMatches(continuation, getContext())) return;
    beginManual({continuation}); ports.feedback.status(t('package.downloadCancelledImport'));
  }
  function beginDirectDownload() {
    if (disposed) return;
    clear(); const id = ++serial;
    attempt = {id, firstByte: false, downloadComplete: false, unlocked: false, dialogDismissed: false, importFlow: false, manual: false};
    blocking = ports.beginBlockingDownload({label: t('player.cancelDownload'), onCancel: cancelledDirectDownload});
    startTimer = timers.setTimeout(() => {
      if (attempt?.id === id && !attempt.firstByte) unlock(t('package.firstByteTimeout'));
    }, 10_000);
    completeTimer = timers.setTimeout(() => {
      if (attempt?.id === id && !attempt.downloadComplete && !getContext().runtimeReady) {
        unlock(t(attempt.firstByte ? 'package.downloadSlow' : 'package.downloadStartTimeout'));
      }
    }, 20_000);
    publish();
  }
  function noteTransfer(message: {kind?: string; mode?: string; loaded?: number; total?: number}) {
    if (disposed || !attempt || attempt.id !== serial || getContext().runtimeReady) return;
    if ((message.kind || (message.mode === 'ogg' ? 'music' : 'game')) !== 'game') return;
    const loaded = Number(message.loaded) || 0, total = Number(message.total) || 0;
    if (loaded > 0 && !attempt.firstByte) {
      attempt.firstByte = true; if (startTimer !== null) timers.clearTimeout(startTimer); startTimer = null;
    }
    if (total > 0 && loaded >= total && !attempt.downloadComplete) {
      attempt.downloadComplete = true; if (completeTimer !== null) timers.clearTimeout(completeTimer); completeTimer = null;
    }
    publish();
  }
  async function importSelection(files: readonly ImportFile[], archivePassword?: string) {
    if (!files.length || !available() || busy) return;
    const automatic = originalFiles().length ? acquisition.importFiles : undefined;
    if (!automatic && files.length !== 1) return;
    lockedFiles = null;
    const id = attempt!.id, game = gameIdForProduct(getContext().product);
    const importContext = capture('launch'), runtimeEpoch = getContext().runtimeEpoch;
    const interruptedLoad = !attempt!.importFlow || attempt!.continuation?.kind === 'launch';
    const retireRuntime = ports.captureUnlaunchedRuntimeReset?.() ?? (() => ports.resetUnlaunchedRuntime());
    const roomImport = ports.roomPreparationForImport?.(attempt!.continuation) ?? null;
    const controller = automatic ? new AbortController() : null;
    conversion = controller;
    busy = true; busyText = t(roomImport ? 'package.importingSimple' : 'package.importing');
    roomImport?.markImporting(); publish();
    try {
      const onProgress: NonNullable<Parameters<PackageAcquisition['importPackage']>[0]['onProgress']> = progress => {
        if (disposed || attempt?.id !== id) return;
        if (automatic) {busyText = progress.message; publish();}
        ports.feedback.playerStatus(progress.message);
      };
      const imported = automatic
        ? await automatic(game, files, {signal: controller?.signal, archivePassword, onProgress})
        : await acquisition.importPackage({game, file: files[0], onProgress});
      if (disposed || attempt?.id !== id) return;
      ports.feedback.toast(t('package.imported', {count: Object.keys(imported.files).length}));
      if (disposed || attempt?.id !== id) return;
      roomImport?.cancelIfImporting();
      if (disposed || attempt?.id !== id) return;
      clear();
      ports.feedback.status(t('package.importedReady'));
      // Retire only the load captured by this import. Publishing completion can
      // synchronously create a new attempt, change routes or start a new Runtime.
      const current = getContext();
      if (!disposed && serial === id && interruptedLoad && runtimeEpoch !== null &&
          current.runtimeEpoch === runtimeEpoch && !current.launched &&
          gameDataContinuationMatches(importContext, current)) {
        try {await retireRuntime(runtimeEpoch);}
        catch (error) {
          if (!disposed && serial === id && gameDataContinuationMatches(importContext, getContext())) {
            const message = preparationErrorText(error);
            ports.feedback.playerStatus(message); ports.feedback.toast(message);
          }
        }
      }
      if (!disposed && serial === id && gameDataContinuationMatches(importContext, getContext())) {
        ports.packageInstalled?.(importContext);
        // A matching room import owns a paused preparation, not a second Start
        // intent. Continue it immediately instead of stranding it as cancelled.
        await roomImport?.resume();
      }
    } catch (error) {
      // After installation, a Runtime retirement failure is not an invalid ZIP.
      if (disposed || attempt?.id !== id) return;
      roomImport?.cancelIfImporting();
      if (error instanceof Error && error.name === 'RetailArchivePasswordError') {
        lockedFiles = files;
        reason = t(archivePassword ? 'package.archiveWrongPassword' : 'package.originalPassword');
        openImport();
        return;
      }
      lockedFiles = null;
      const message = preparationErrorText(error); ports.feedback.playerStatus(message);
      const storageFailure = /IndexedDB|存储|写入|配额|quota|浏览器已清理|持久化/i.test(message);
      const reasonKey = automatic
        ? storageFailure ? 'package.importStorageFailed' : 'package.originalInvalid'
        : getContext().importServer ? 'package.importServerMissing' : storageFailure ? 'package.importStorageFailed' : 'package.importInvalid';
      reason = t(reasonKey, {reason: message});
      openImport(); ports.feedback.toast(message);
    } finally {
      if (conversion === controller) conversion = null;
      if (!disposed && (!attempt || attempt.id === id)) {busy = false; publish();}
    }
  }
  async function handleLaunchFailure(error: unknown): Promise<boolean> {
    if (disposed || getContext().launched) return false;
    const message = preparationErrorText(error);
    if (message === 'EAGLER_RUNTIME_SESSION_SUPERSEDED') return false;
    const cancelled = error && typeof error === 'object' && 'name' in error && error.name === 'AbortError' || /已取消下载/.test(message);
    if (!cancelled && !isGameDataAcquisitionFailure(error)) return false;
    const captured = capture('launch');
    if (!await closeOrReset() || disposed || !gameDataContinuationMatches(captured, getContext())) return true;
    if (cancelled) {beginManual(); ports.feedback.status(t('package.downloadCancelledImport')); return true;}
    if (getContext().importServer) {
      beginImportRequired(message); ports.feedback.status(message); ports.feedback.toast(message); return true;
    }
    const detail = downloadFailureDetail(error, t) || message;
    beginManual({reason: `${t('package.resourceFailureLocal')}\n\n${detail}`, continuation: captured, useReasonVerbatim: true});
    ports.feedback.status(`${t('package.resourceFailureStatus')} | ${detail}`); return true;
  }
  publish();
  return Object.freeze({
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};}, getSnapshot: () => snapshot,
    refresh: publish, clear, finish: clear, beginManual, beginImportRequired, beginDirectDownload, noteTransfer, unlock,
    openManual() {
      if (isThkkd()) beginManual({reason:t('package.thkkdImportHint'),useReasonVerbatim:true});
      else if (originalFiles().length) beginManual({reason: t(originalFiles().length === 1 ? 'package.importShort' : 'package.importShortWav'), useReasonVerbatim: true});
      else beginManual({reason: t('package.manualImportIntro')});
    },
    openImport,
    dismissImport() {if (busy) return; lockedFiles = null; importOpen = false; linkOpen = false; if (attempt) attempt.dialogDismissed = true; publish();},
    openLink() {if (available() && !busy && getContext().fallback) {linkOpen = true; presentationRevision++; publish();}},
    closeLink() {linkOpen = false; publish();},
    async chooseFile(archivePassword?: string) {
      if (!available() || busy) return;
      if (lockedFiles) {
        if (archivePassword) await importSelection(lockedFiles, archivePassword);
        return;
      }
      const id = attempt!.id;
      const files = isThkkd()
        ? ports.pickFiles ? await ports.pickFiles({accept:'.dxa,.zip,application/zip'})
          : [await ports.pickFile({accept:'.dxa,.zip,application/zip'})].filter((file):file is ImportFile=>file!==null)
        : originalFiles().length && ports.pickFiles
        ? await ports.pickFiles({accept: originalGameFileAccept})
        : [await ports.pickFile({accept: '.zip,.dat,application/zip'})].filter((file): file is ImportFile => file !== null);
      if (!disposed && attempt?.id === id) await importSelection(files);
    },
    importSelection, handleLaunchFailure,
    importFile(file: ImportFile | null) {return importSelection(file ? [file] : []);},
    async cancelDirectDownload() {await blocking?.cancel();},
    dispose() {if (disposed) return; clear(); disposed = true; listeners.clear();},
  });
}
export type GameDataImportModel = ReturnType<typeof createGameDataImportModel>;
