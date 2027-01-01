import {createReplayUploads, uploadReplay} from '../../../common/browser/competition-replay-upload.mjs';
import {multiplayerGameplayPlayer} from '../../src/launcher/multiplayer-relay-url.mts';
import {isCompetition} from '../../../common/contracts/competition.mjs';
// Selective service extraction from the audited candidate. Main remains the
// behavioral authority; first-frame and localized fallback policy are restored
// below. No candidate UI, core replacement or test oracle is imported.
import type {Translate} from '../i18n';
import {allowsTemporarySolo, runtimeLeaseId, runtimeSaveKey, reserveSaveWriter, RuntimeSaveBusyError, supportsTemporarySave, type FirstSaveMigration, type RuntimeSaveWriter, type SaveHost} from './runtime-save';
import {linkAbortSignals, waitWithAbort} from './abort-signals';
import {directPreloadRuntimeUrl} from './direct-preload-runtime';
import {liveRuntimeEntryAuthorized, requireTh128MultiplayerPreview, requireTh128PreviewRoomGeneration} from './runtime-entry-authority';
import {errorText} from './error-text';
import {GameDataAcquisitionError} from './game-data-acquisition';
import {isTh075Resources,openTh075ManagedResources} from '../../package/th075-resources.mjs';
import {isHsobReplayPath, isReplayFilePath} from '../../src/launcher/replay-files.mts';
import type {SiteManifest} from '../../src/contracts/site-manifest.mts';
/**
 * Bounded current-main Runtime orchestration seam, independent of React/DOM UI.
 * The caller supplies ONE permanent direct iframe and a resolved launch plan.
 * Package acquisition, language/music selection and MIDI/focus bridges are still
 * owned by separate services; this module owns only the Runtime lifecycle.
 * No private score-slot/storage policy is introduced here: save means Runtime sync.
 */
import { HOST_PROTOCOL, PRODUCT_GAMES, isGameId, multiplayerProductIdForGame, type GameId } from '../../src/contracts/product-catalog.mts';
import {
  RUNTIME_EPOCH_QUERY_PARAMETER, RUNTIME_PROTOCOL_COMMAND_BEHAVIOR,
  parseRuntimeInboundMessage, isRuntimeResponseMessage, runtimeMatch,
  type RuntimeCommandPayloads, type RuntimeProtocolCommand, type RuntimeResponseMessage,
  type RuntimeEventMessage, type RuntimeEventPayloads, type RuntimeConfigureOptions,
} from '../../src/contracts/runtime-protocol.mts';
import type { InstalledPackageGeneration } from '../../src/contracts/package-read-models.mts';
import {saveDirectoryLanguage, type SaveLanguage} from '../../src/launcher/replay-storage-policy.mts';
import {sha256Hex} from '../../src/launcher/sha256.mts';
import {runtimeOggFileIds} from './game-music-selection';
import { createRuntimeSessionOwner, type RuntimeSessionToken } from '../../src/launcher/runtime-session.mts';
import { createManagedRuntimeGenerationLease } from '../../src/launcher/runtime-generation-lease.mts';
import { managedRuntimeUrl, readManagedRuntimeData, readManagedRuntimeResource } from '../../src/launcher/runtime-preparation.mts';
import {isLegacyPreloadPackage, readPreloadOriginalFiles} from '../../compat/preload-original-files.mjs';
import {TH128_PACKAGE_VERSION, provideTh128ManagedPackage, requireTh128BasePackage, type Th128ManagedPackage, type Th128CloudLanguage} from '../../src/launcher/th128-managed-package.mts';
import { prepareRuntimeLaunch } from '../../src/launcher/runtime-launch.mts';
import type {RuntimeDownloadProgress} from '../../src/contracts/runtime-generations.mts';
import {packageNetworkMetadata} from './preparation-network';
import { createNetworkActivityTracker, type NetworkActivitySnapshot } from '../../src/launcher/network-activity.mts';
import { confirmRuntimeClose, type RuntimeCloseDecision } from '../../src/launcher/launcher-lifecycle.mts';
import { deliverRuntimeInput, type HostedKeySpec, type TouchRuntimeContext, type RuntimeMessageTarget } from '../../src/launcher/touch-runtime-protocol.mts';
import type {TouchLayout} from '../../src/launcher/touch-layout-model.mts';
import { retainPackageGeneration, releasePackageGeneration } from '../../package/package-store.mjs';
import { createRuntimeAudioMix, type RuntimeAudioWindow } from './runtime-audio-mix';

// Older embedded clients omit the competition ID on this host callback.
const uploadTh09Replay = (grant: Omit<Parameters<typeof uploadReplay>[0], 'game'>, bytes: Uint8Array) =>
  uploadReplay({...grant, game: 'th09'}, bytes);

export interface RuntimeFilesystem {
  mkdirTree(path: string): void;
  writeFile(path: string, bytes: Uint8Array, options: { canOwn: boolean }): void;
}
export interface RuntimeWindow extends RuntimeMessageTarget, RuntimeAudioWindow {
  readonly core?: {eagler_touch_configure?(enabled: number, held: number): number};
  readonly devicePixelRatio?: number;
  readonly __eaglerRoomHud?: {
    readonly active: boolean;
    openRoomSocket(url: string, serial: number): WebSocket;
  };
  readonly document: object;
  readonly WebSocket?: typeof WebSocket;
  readonly location: { href: string; replace(url: string): void };
  addEventListener?(type: string, listener: EventListener): void;
  removeEventListener?(type: string, listener: EventListener): void;
  FS?: RuntimeFilesystem;
  Module?: RuntimeAudioWindow['Module'] & { FS?: RuntimeFilesystem;
    eaglerPixelPerfect?: boolean;
    onTouchPanel?: (open: boolean) => void;
    onTouchPreferences?: (music: number, effects: number, fire?: boolean) => void;
    touhouMusicMode?: 'ogg' | 'midi' | 'none' };
}
/** Read-only native event surface; no filesystem or lifecycle mutation port. */
export interface RuntimeMidiEventTarget {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}
export interface RuntimeMidiEventContext {
  readonly epoch: number;
  readonly game: GameId;
  readonly document: object;
  readonly target: RuntimeMidiEventTarget;
  readonly music: 'ogg' | 'midi' | 'none';
}
export interface RuntimeFrame {
  readonly contentWindow: RuntimeWindow | null;
  /** Emergency cleanup is allowed only with positive evidence of DOM removal. */
  readonly isConnected?: boolean;
  addEventListener(type: 'load', listener: EventListener): void;
  removeEventListener(type: 'load', listener: EventListener): void;
}
export interface ManagedDataRequest { game: string; generation: string; epoch: number; preferBlob?: boolean; packageVersion?: string; th075Resources?: 1 }
type ManagedDataReceipt = Awaited<ReturnType<typeof readManagedRuntimeData>> & {managedPackage?: Th128ManagedPackage; th075Resources?: Awaited<ReturnType<typeof openTh075ManagedResources>>};
interface ManagedMusicRequest extends ManagedDataRequest {path: string; signal?: AbortSignal}
interface CapturedReplay {
  game: string;
  session: string;
  start: number;
  epoch: number;
  bytes: Uint8Array;
  replayScope?: string;
}
export interface RuntimeHost extends SaveHost {
  location: { href: string; origin: string };
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  __eaglerSoloSaveSignalV1?: (game: string, epoch: number) => AbortSignal | null;
  __eaglerRoomSaveSignalV1?: (game: string, epoch: number, guard?: 'reconcile') => AbortSignal | null;
  __eaglerPrepareManagedRuntimeDataV1?: (request: ManagedDataRequest) => Promise<ManagedDataReceipt>;
  __eaglerReadRuntimeMusicV1?: (request: ManagedMusicRequest) => Promise<ArrayBuffer>;
  __eaglerUploadTh09ReplayV1?: typeof uploadTh09Replay;
  __eaglerCaptureReplayV1?: (input: CapturedReplay)=>void;
}
export interface RuntimeLauncherControls {
  readonly restartButtonEnabled: boolean;
  readonly thpracTouchControlsEnabled: boolean;
  readonly magnifierEnabled: boolean;
  readonly touchLayout: TouchLayout | null;
  /** Applied by the active touch renderer. */
  readonly touchControlOpacity?: number;
}
export interface RuntimeLauncherControlContext {
  readonly epoch: number;
  readonly game: GameId;
  readonly runtimeVariant: 'normal' | 'multiplayer';
  readonly options: Readonly<RuntimeConfigureOptions>;
  readonly launcherControls: Readonly<RuntimeLauncherControls>;
}
export interface RuntimePlan {
  game: GameId;
  runtimeVariant: 'normal' | 'multiplayer';
  /** Main file-only ensureRuntime(false) stops at native-ready, before configure. */
  fileOnly?: boolean;
  /** An already installed, verified Package Store generation, never mutable current lookup. */
  generation: InstalledPackageGeneration | null;
  /** Exact original hosted emscripten-preload fallback, with no Package DATA. */
  directPreloadHost?: SiteManifest;
  th075ResourcesRemote?: boolean;
  th128CloudLanguage?: Th128CloudLanguage;
  /** Optional resources acquired after native ready; never replaces loaded DATA. */
  resourceGeneration?: InstalledPackageGeneration;
  entry: string;
  /** Must reflect the current Site Manifest's runtimeManifest capability. */
  publishedRuntime: boolean;
  /** Exact validated Host authorizing live development code, never a fallback. */
  developmentRuntimeHost?: SiteManifest;
  runtimeHost?: SiteManifest;
  localCatalogRuntime?: boolean;
  /** Room agreement is available before native ready/configure. */
  multiplayerProgram?: {generation?: string; agreed?: boolean};
  /** Exact current wire payload. Adonis options are passed through, never inferred. */
  configure: RuntimeCommandPayloads['configure'];
  /** Package resource IDs selected by the acquisition owner, excluding DATA/code. */
  resourceFileIds?: readonly string[];
  /** Verified managed OGG; fallback permission is attested by the acquisition
   * owner against the validated Host and successfully prepared MIDI bridge. */
  localOgg?: {fileIds: readonly string[]; fallbackToMidi: boolean};
  /** Optional tracks bound to this Runtime's Package and resolved on selection. */
  deferredOgg?: Readonly<Record<string,{id?:string;url?:string;bytes?:number;sha256?:string}>>;
  /** Click-time Launcher-only controls, never added to native configure wire. */
  launcherControls?: RuntimeLauncherControls;
}
export type RuntimeReadyContinuation = (epoch: number) => Promise<RuntimePlan>;
export interface RuntimeRoomReturnContext {
  readonly epoch: number;
  readonly launchSerial: number;
  readonly netplayUrl: string;
  readonly player: number;
  readonly spectator: boolean;
}
export type RuntimePhase = 'idle' | 'loading' | 'configuring' | 'prepared' | 'launching' | 'running' | 'saving' | 'exited' | 'error';
export type RuntimeRequestCommand = 'playback' | 'spectator-playback' | 'list' | 'read' | 'write' | 'remove' | 'resources' | 'retry-music' | 'display-options';
export type RuntimeFileCommand = 'list' | 'read' | 'write' | 'remove';
/** Exclusive access to the existing prepared Runtime filesystem, never another writer. */
export interface RuntimeFileSession {
  readonly epoch: number;
  send<C extends RuntimeFileCommand>(command: C, payload: RuntimeCommandPayloads[C]): Promise<RuntimeResponseMessage>;
  /** Replay path handoff belongs to this same filesystem owner. */
  playback(payload: RuntimeCommandPayloads['playback']): Promise<RuntimeResponseMessage>;
  sync(): Promise<void>;
  /** Retire this native owner, restore the captured plan and keep the same lock. */
  restart(options?: {sync?: boolean}): Promise<RuntimeFileSession>;
  /** Imported bytes already have native persistence acknowledgment. */
  retire(): Promise<void>;
}
export type RuntimeInputCommand = 'keyboard' | 'keyboard-clear' | 'touch-controls' | 'touch-cancel' | 'direct-touch' | 'thprac-mouse' | 'network-cancel';
export interface RuntimeSnapshot {
  readonly nativeTouch?: boolean;
  readonly touchPanelOpen?: boolean;
  readonly phase: RuntimePhase;
  readonly fileOperationBusy: boolean;
  /** Current token's authored plan role; presentation only, never an RPC bypass. */
  readonly fileOnly: boolean;
  /** Language-specific mount selected by this document's file URL or acknowledged configure. */
  readonly saveLanguage?: SaveLanguage;
  readonly temporarySave?: boolean;
  readonly legacySaveRisk?: boolean;
  readonly game: GameId | null;
  readonly runtimeVariant?: RuntimePlan['runtimeVariant'];
  readonly epoch: number | null;
  readonly generationId: string | null;
  readonly codeGeneration: string | null;
  readonly source: string | null;
  readonly ready: boolean;
  readonly launched: boolean;
  readonly roomPreviewSupported?: boolean;
  readonly roomReturnSupported?: boolean;
  readonly matchLaunchSerial?: boolean;
  readonly roomPreview?: boolean;
  readonly firstFrame: boolean;
  /** The runtime can service a room launch before the player owns its controls. */
  readonly roomInputPending?: boolean;
  readonly th128RoomPath?: RuntimeEventPayloads['first-frame']['th128RoomPath'];
  /** Main's nonfatal diagnostic watchdog is separate from caller-requested waits. */
  readonly firstFrameTimedOut: boolean;
  /** Epoch-scoped engine dry run; never a gameplay/save session. */
  readonly multiplayerPreflight?: boolean;
  /** Launch-scoped effective choice, distinct from durable user preferences. */
  readonly music?: 'ogg' | 'midi' | 'none' | null;
  readonly musicWarning?: string | null;
  readonly spectator: boolean;
  readonly error: string | null;
  readonly saveError: string | null;
  /** The native document can no longer service sync; a retained epoch is cleanup-only. */
  readonly saveUnavailable: boolean;
  /** Failure to retire the frame, distinct from failure to persist Runtime data. */
  readonly closeError: string | null;
  readonly saveRoot: string | null;
  readonly scoreFile: string | null;
  readonly configFiles: readonly string[];
  readonly runtimeInfo: Readonly<RuntimeEventPayloads['runtime-info']>;
  /** Native Runtime report only; validating/mirroring/fixing room timing is outside this seam. */
  readonly netplayTiming: unknown;
  readonly progress: Readonly<RuntimeEventPayloads['transfer']> | null;
  readonly exit: Readonly<RuntimeEventPayloads['exit']> | null;
}
export interface RuntimeDependencies {
  prepareCode: typeof prepareRuntimeLaunch;
  readData: typeof readManagedRuntimeData;
  readResource: typeof readManagedRuntimeResource;
  retainGeneration: typeof retainPackageGeneration;
  releaseGeneration: typeof releasePackageGeneration;
}
type Timer = ReturnType<typeof setTimeout>;
export interface RuntimeTimers {
  setTimeout(callback: () => void, ms: number): Timer;
  clearTimeout(timer: Timer): void;
  setInterval(callback: () => void, ms: number): Timer;
  clearInterval(timer: Timer): void;
}
export interface RuntimeLocalResourceProgress {
  epoch: number;
  game: GameId;
  generationId: string;
  phase: 'initial' | 'remaining';
  loaded: number;
  total: number;
  completed: number;
  files: number;
  speed: number;
}
export interface RuntimeServiceOptions {
  confirmLegacyMigration?(game: GameId, signal: AbortSignal): Promise<boolean>;
  confirmLegacyExit?(game: GameId, signal: AbortSignal, preparingRoom?: boolean): Promise<boolean>;
  confirmLegacyQuit?(game: GameId, signal: AbortSignal): Promise<boolean>;
  configureDisplay?(runtime: RuntimeWindow, controls: RuntimeLauncherControlContext,
    current: () => boolean): boolean;
  translate: Translate;
  frame: RuntimeFrame;
  hostWindow?: RuntimeHost;
  /** Explicit application mount, independent of a Router's current URL. */
  baseUrl: string;
  fetchImpl?: typeof fetch;
  worker?: NonNullable<Parameters<typeof prepareRuntimeLaunch>[1]>['worker'];
  dependencies?: Partial<RuntimeDependencies>;
  timers?: RuntimeTimers;
  timeouts?: { ready?: number; configure?: number; command?: number; launch?: number; firstFrame?: number; lease?: number };
  /** Authenticated source role captured before terminal events reset the snapshot.
   * Callback metadata only; never appended to a Runtime protocol message. */
  onEvent?: (message: RuntimeEventMessage, context: Readonly<{epoch: number; fileOnly: boolean}>) => void;
  /** A local menu presentation cannot stand in for a pending team-exit receipt. */
  deferRoomMenu?(run: RuntimeRoomReturnContext): boolean;
  onNetworkChange?: (snapshot: NetworkActivitySnapshot) => void;
  /** Another tab holds the product lock, or this play session started as a copy. */
  temporarySolo?(game: GameId): boolean;
  /** Optional document-wide tracker; supplying it avoids a second fetch owner. */
  network?: ReturnType<typeof createNetworkActivityTracker>;
  onLocalResourceProgress?: (progress: RuntimeLocalResourceProgress) => void;
  onWarning?: (error: unknown) => void;
  onUpdateReady?: (game: GameId, epoch: number) => void;
  /** Discard the retired child browsing context while retaining its host node. */
  onFrameRetired?: () => void;
  /** The same file operation reopened its own Runtime for verification. */
  onFileSessionRestart?: (previousEpoch: number, nextEpoch: number) => void;
}
/** Recovery uses the deadline kind, independently of translated presentation. */
export class RuntimeWaitTimeoutError extends Error {
  override name = 'RuntimeWaitTimeoutError';
  constructor(readonly waitKind: 'ready' | 'first-frame', message: string) {super(message);}
}
export class RuntimeSessionSupersededError extends Error {
  override name = 'AbortError';
  constructor() { super('EAGLER_RUNTIME_SESSION_SUPERSEDED'); }
}
export class RuntimeOperationError extends Error { errno?: number }
class LocalOggBytesError extends Error {}
const initialSnapshot = (): RuntimeSnapshot => Object.freeze({
  phase: 'idle', fileOperationBusy: false, fileOnly: false, saveLanguage: undefined, temporarySave: false, legacySaveRisk: false,
  game: null, epoch: null, generationId: null, codeGeneration: null, source: null,
  ready: false, launched: false, nativeTouch: false, firstFrame: false, firstFrameTimedOut: false, spectator: false, error: null, saveError: null,
  saveUnavailable: false, closeError: null,
  saveRoot: null, scoreFile: null, configFiles: Object.freeze([]), runtimeInfo: Object.freeze({}),
  netplayTiming: null, progress: null, exit: null,
  music: null, musicWarning: null,
});
interface PendingRequest {
  token: RuntimeSessionToken;
  resolve(response: RuntimeResponseMessage): void;
  reject(error: unknown): void;
  timer: Timer;
  progress?: (mode: string, loaded: number) => void;
}
interface Waiter { token: RuntimeSessionToken; kind: 'ready' | 'first-frame'; resolve(): void; reject(error: unknown): void; timer: Timer }

export function createRuntimeService(options: RuntimeServiceOptions) {
  const host = options.hostWindow ?? window as unknown as RuntimeHost;
  const replayUploads=new Map<string,ReturnType<typeof createReplayUploads>>();
  const replayQueue=(game:string)=>{let queue=replayUploads.get(game);if(!queue){queue=createReplayUploads(game);replayUploads.set(game,queue);}return queue;};
  // Old installed games only echo the public session. It is sufficient
  // until a second scope uses that same session in this prepared frame.
  const legacyReplayOwners = new WeakMap<RuntimeSessionToken, Map<string, string | null>>();
  function bindReplayOwner(token: RuntimeSessionToken, url: string | undefined) {
    const owner = multiplayerGameplayPlayer(url);
    if (!owner) return;
    const scopes = legacyReplayOwners.get(token) ?? new Map<string, string | null>();
    const scope = owner.replayScope ?? '';
    if (!scopes.has(owner.session)) scopes.set(owner.session, scope);
    else if (scopes.get(owner.session) !== scope) scopes.set(owner.session, null);
    legacyReplayOwners.set(token, scopes);
  }
  function captureReplay(input: CapturedReplay){
    // A prepared frame keeps its epoch across consecutive games and seat changes.
    const controls = getLauncherControlContext();
    if (!snapshot.launched || snapshot.spectator || controls?.runtimeVariant !== 'multiplayer' ||
        input?.epoch !== controls.epoch || input.game !== controls.game || !isCompetition(input.game)) return;
    const owner = multiplayerGameplayPlayer(controls.options.netplayUrl);
    if (!owner || input.session !== owner.session || owner.player !== controls.options.netplayPlayer) return;
    const token = sessions.current();
    if (!token) return;
    const scope = input.replayScope ?? legacyReplayOwners.get(token)?.get(input.session);
    if (scope !== (owner.replayScope ?? '')) return;
    replayQueue(input.game).capture(input.session, input.start, input.bytes, owner.replayScope);
  }
  function requestReplayUpload(grant:unknown):Promise<string|undefined>{
    if(!grant||typeof grant!=='object'||!('game'in grant)||!isCompetition(grant.game))return Promise.resolve(undefined);
    return replayQueue(String(grant.game)).request(grant);
  }
  const frame = options.frame;
  const baseUrl = new URL(options.baseUrl, host.location.href).href;
  const origin = new URL(baseUrl).origin;
  if (origin !== host.location.origin) throw new Error('Runtime must share the Launcher origin');
  if (host.__eaglerPrepareManagedRuntimeDataV1) throw new Error('A Runtime DATA owner is already installed');
  const timers: RuntimeTimers = options.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => clearTimeout(id),
    setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: id => clearInterval(id),
  };
  const deps: RuntimeDependencies = { prepareCode: prepareRuntimeLaunch, readData: readManagedRuntimeData,
    readResource: readManagedRuntimeResource, retainGeneration: retainPackageGeneration,
    releaseGeneration: releasePackageGeneration, ...options.dependencies };
  const network = options.network ?? createNetworkActivityTracker({ fetchImpl: options.fetchImpl ?? globalThis.fetch.bind(globalThis), onChange: options.onNetworkChange });
  const programTransfers = new Map<string, {id: string; epoch: number}>();
  function finishProgramTransfers(epoch?: number) {
    for (const [key, task] of programTransfers) if (epoch === undefined || task.epoch === epoch) {
      network.finish(task.id); programTransfers.delete(key);
    }
  }
  function programProgress(token: RuntimeSessionToken, progress: RuntimeDownloadProgress) {
    if (disposed || !sessions.isCurrent(token) || !isGameId(token.game)) {finishProgramTransfers(token.id); return;}
    const key = `${token.id}:${progress.path}`, current = programTransfers.get(key);
    if (progress.phase === 'complete' || progress.phase === 'failed') {
      if (current) {network.finish(current.id); programTransfers.delete(key);} return;
    }
    const id = current?.id ?? network.begin({...packageNetworkMetadata(token.game, new URL(progress.path, baseUrl), baseUrl, options.translate),
      url: new URL(progress.path, baseUrl).href, phase: progress.phase, loaded: progress.loaded, total: progress.total});
    programTransfers.set(key, {id, epoch: token.id});
    if (current) network.update(id, {phase: progress.phase, loaded: progress.loaded, total: progress.total});
  }
  const sessions = createRuntimeSessionOwner();
  const audioMix = createRuntimeAudioMix(options.onWarning);
  const generations = createManagedRuntimeGenerationLease();
  const listeners = new Set<() => void>();
  const eventListeners = new Set<(message: RuntimeEventMessage) => void>();
  const roomReturnListeners = new Set<(context: RuntimeRoomReturnContext) => void>();
  const pending = new Map<string, PendingRequest>();
  const waiters = new Set<Waiter>();
  let snapshot = initialSnapshot();
  let disposed = false;
  let detachedFrameLost = false;
  let terminalLossEpoch: number | null = null;
  let operation = 0;
  let requestSerial = 0;
  let lease: { id: string; timer: Timer } | null = null;
  let runtimeDocument: object | null = null;
  let preparedPlan: RuntimePlan | null = null;
  let roomMenuConfigure: RuntimePlan['configure'] | null = null;
  type RoomReturnTask = {epoch: number; serial: number; promise: Promise<void>};
  let roomReturnPending: RoomReturnTask | null = null;
  let roomExitPending: RoomReturnTask | null = null;
  let roomLaunchSerial = 0;
  let roomReturnContext: RuntimeRoomReturnContext | null = null;
  let presentedRoomMenu: RuntimeRoomReturnContext | null = null;
  let codeUpdate: {epoch:number; check:NonNullable<Awaited<ReturnType<typeof prepareRuntimeLaunch>>['checkForUpdate']>} | null = null;
  const updateNotices = new Set<string>();
  let oggExtensionTail: Promise<void> = Promise.resolve();
  let launcherControlContext: RuntimeLauncherControlContext | null = null;
  let launchRequested = false;
  interface PreflightOwner {epoch: number | null; interrupt?(): void}
  let preflight: PreflightOwner | null = null;
  let preflightEpoch: number | null = null;
  let closing: Promise<boolean> | null = null;
  let closeStep: AbortController | null = null;
  let fileClosing: Promise<boolean> | null = null;
  interface FileSessionOwner { token: RuntimeSessionToken; promise: Promise<unknown>; invalidated: boolean; restarting: boolean; invalidate(): void }
  let fileSession: FileSessionOwner | null = null;
  function invalidateFileSession() { fileSession?.invalidate(); }
  let firstFrameWatchdog: Timer | null = null;
  function clearFirstFrameWatchdog() {
    if (firstFrameWatchdog !== null) timers.clearTimeout(firstFrameWatchdog);
    firstFrameWatchdog = null;
  }
  function armFirstFrameWatchdog(token: RuntimeSessionToken, timeout: number) {
    clearFirstFrameWatchdog();
    firstFrameWatchdog = timers.setTimeout(() => {
      firstFrameWatchdog = null;
      if (!sessions.isCurrent(token) || !snapshot.ready || snapshot.firstFrame) return;
      update({firstFrameTimedOut: true});
    }, timeout);
  }

  const warn = (error: unknown) => options.onWarning?.(error);
  function update(patch: Partial<RuntimeSnapshot>) {
    if (disposed) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of listeners) listener();
  }
  function assertOwned(token: RuntimeSessionToken) {
    if (disposed || frame.isConnected === false || !sessions.isCurrent(token)) throw new RuntimeSessionSupersededError();
  }
  function assertCurrent(token: RuntimeSessionToken) {
    assertOwned(token);
    // A failed clear can retain the document and epoch solely for cleanup. Its
    // old async operations must not write DATA/resources or resume live state.
    if (snapshot.saveUnavailable) throw new RuntimeSessionSupersededError();
  }
  function rejectPending(error: unknown) {
    clearFirstFrameWatchdog();
    for (const item of pending.values()) { timers.clearTimeout(item.timer); item.reject(error); }
    pending.clear();
    for (const item of waiters) { timers.clearTimeout(item.timer); item.reject(error); }
    waiters.clear();
  }
  let resourceLease: {id: string; timer: Timer} | null = null;
  let saveWriter: RuntimeSaveWriter | null = null;
  let saveMount: {signal: AbortSignal; discard(): void} | null = null;
  const guardedSaves = new WeakSet<RuntimeSessionToken>();
  let retiringWriter: ReturnType<typeof observeBlankFrame> | null = null;
  // An IndexedDB request queued behind a frozen page may never get even a
  // blocked event. Bound the storage operation, never the player's decision.
  async function saveQuery<T>(task: Promise<T>, signal?: AbortSignal, timeoutKey: 'error.storageTimeout' | 'cloudSave.migrationCheckTimeout' = 'error.storageTimeout') {
    const timeout = new AbortController();
    const linked = linkAbortSignals(timeout.signal, saveWriter?.signal, signal);
    const timer = timers.setTimeout(() => timeout.abort(new Error(options.translate(timeoutKey))),
      options.timeouts?.command ?? 15_000);
    try {return await waitWithAbort(task, linked.signal);}
    finally {timers.clearTimeout(timer); linked.dispose();}
  }
  function assertSoloWriter() {
    if (snapshot.runtimeVariant === 'normal' && saveWriter && !saveWriter.assert())
      throw new RuntimeSaveBusyError(options.translate('cloudSave.sameBrowserActive'));
  }
  // A program retry or migration reload keeps the tab's lock, but the
  // discarded document may still be scanning IDBFS for a pending flush.
  function mountSignal(writer: RuntimeSaveWriter) {
    if (!saveMount) {
      const lifetime = new AbortController();
      const {signal} = linkAbortSignals(writer.signal, lifetime.signal);
      saveMount = {signal, discard: () => lifetime.abort()};
    }
    return saveMount.signal;
  }
  function soloSaveSignal(game: string, epoch: number) {
    const token = sessions.current();
    if (!token || token.game !== game || token.id !== epoch || token.runtimeVariant !== 'normal' ||
        !saveWriter?.assert()) return null;
    return mountSignal(saveWriter);
  }
  function roomSaveSignal(game: string, epoch: number, guard?: 'reconcile') {
    const token = sessions.current();
    if (!token || token.game !== game || token.id !== epoch || token.runtimeVariant !== 'multiplayer' ||
        !saveWriter?.assert()) return null;
    if (guard === 'reconcile') guardedSaves.add(token);
    return mountSignal(saveWriter);
  }
  function retireSaveWriter() {
    closeStep?.abort();
    if (frame.isConnected === false) retiringWriter?.finish();
    const writer = saveWriter;
    if (!writer) return;
    saveMount = null; // The final pagehide may still save until writer.release().
    saveWriter = null;
    // Navigation is only a request. The document may still flush IDBFS in
    // pagehide, even if close times out or its successor gets cancelled.
    if (frame.isConnected === false || isBlankFrame()) {
      writer.release();
      return;
    }
    retiringWriter = observeBlankFrame(() => {
      retiringWriter = null;
      writer.release();
    });
  }
  function releaseLease() {
    const previous = lease; lease = null;
    if (previous) {
      timers.clearInterval(previous.timer);
      void deps.releaseGeneration(previous.id).catch(warn);
    }
    const resources = resourceLease; resourceLease = null;
    if (resources) {timers.clearInterval(resources.timer);void deps.releaseGeneration(resources.id).catch(warn);}
  }
  function getInputContext(): TouchRuntimeContext {
    let target: RuntimeMessageTarget | null = null;
    const token = sessions.current();
    if (token && snapshot.ready) {
      try { target = runtimeIdentity(token).runtime; } catch { /* A replaced document never receives old input. */ }
    }
    return { target, targetOrigin: origin, protocol: HOST_PROTOCOL,
      game: snapshot.game ?? '', epoch: sessions.current()?.id ?? 0,
      launched: (snapshot.launched && !snapshot.roomInputPending) || (snapshot.roomPreview === true && snapshot.phase === 'prepared' && !launchRequested && preparedPlan?.configure.options?.netplayMode !== 'lan'),
      ready: snapshot.ready, spectator: snapshot.spectator && snapshot.runtimeInfo.spectatorMenu !== true };
  }
  function getLauncherControlContext(): RuntimeLauncherControlContext | null {
    const token = sessions.current();
    if (!token || !snapshot.ready || !preparedPlan || launcherControlContext?.epoch !== token.id) return null;
    try {runtimeIdentity(token); return launcherControlContext;} catch {return null;}
  }
  function getRoomHud() {
    const token = sessions.current();
    // Keep launcher chat usable while the room cover hides the native HUD.
    if (!token || !snapshot.ready || !snapshot.launched || snapshot.roomInputPending || !snapshot.firstFrame || snapshot.spectator) return null;
    try {return runtimeIdentity(token).runtime.__eaglerRoomHud ?? null;} catch {return null;}
  }
  function getMidiEventContext(): RuntimeMidiEventContext | null {
    const token = sessions.current();
    if (!token || !snapshot.ready || !preparedPlan || preparedPlan.game !== token.game) return null;
    try {
      const identity = runtimeIdentity(token), target = identity.runtime;
      if (typeof target.addEventListener !== 'function' || typeof target.removeEventListener !== 'function') return null;
      return Object.freeze({epoch: token.id, game: token.game, document: identity.document,
        target: target as RuntimeMidiEventTarget, music: preparedPlan.configure.music});
    } catch { return null; }
  }
  function reset(phase: RuntimePhase = 'idle', error: string | null = null,
    exit: RuntimeSnapshot['exit'] = null, saveError: string | null = null, fileOwner?: FileSessionOwner): boolean {
    if (fileOwner && (fileOwner !== fileSession || fileOwner.invalidated)) throw new RuntimeSessionSupersededError();
    if (frame.isConnected === false) { disposeDetachedFrame(); return false; }
    const context = getInputContext();
    // An operation's catch may retry cleanup after a native/document loss. That
    // retry must not replace the terminal report with its incidental clear
    // failure, or interpret successful frame cleanup as acknowledgment of loss.
    const preserveTerminal = phase === 'error' && snapshot.saveUnavailable;
    if (preserveTerminal) {
      error = snapshot.error ?? error;
      exit = snapshot.exit ?? exit;
      saveError = snapshot.saveError ?? saveError;
    }
    const saveUnavailable = preserveTerminal || exit !== null || (phase === 'error' && saveError !== null);
    const hasTerminalSaveLoss = phase === 'error' && saveError !== null;
    // An exit before readiness has no save risk. It may require another frame
    // cleanup attempt, but must not require consent to a loss that never existed.
    if (hasTerminalSaveLoss) terminalLossEpoch = sessions.current()?.id ?? terminalLossEpoch;
    if (context.ready && context.target) for (const command of ['keyboard-clear', 'touch-cancel']) {
      try { deliverRuntimeInput(context, { protocol: HOST_PROTOCOL, game: context.game, epoch: context.epoch, command }); }
      catch (failure) { warn(failure); }
    }
    try {
      // Invalidate only after the replacement call succeeds. If navigation is
      // rejected, a connected game and its Package lease must remain recoverable.
      if (snapshot.source !== null) replaceFrameLocation('about:blank', sessions.current());
    } catch (failure) {
      const cleanupError = `Could not clear Runtime iframe: ${errorText(failure)}`;
      invalidateFileSession();
      rejectPending(failure);
      update({ phase: 'error', error: error ?? snapshot.error ?? cleanupError,
        closeError: cleanupError, saveError: saveError ?? snapshot.saveError,
        ...(saveUnavailable ? { ready: false, launched: false, saveUnavailable: true } : {}),
        ...(exit ? { exit } : {}) });
      warn(failure);
      return false;
    }
    if (!fileOwner) invalidateFileSession();
    retireSaveWriter();
    operation++;
    finishProgramTransfers(); sessions.clear(); generations.clear(); releaseLease();
    rejectPending(new RuntimeSessionSupersededError());
    audioMix.retire();
    runtimeDocument = null; preparedPlan = null; roomMenuConfigure = null; roomReturnPending = roomExitPending = null; roomReturnContext = presentedRoomMenu = null; roomLaunchSerial = 0; launchRequested = false;codeUpdate = null;
    if (!hasTerminalSaveLoss) preflightEpoch = null;
    if (!hasTerminalSaveLoss) terminalLossEpoch = null;
    snapshot = initialSnapshot(); update({ phase, error, exit, saveError,
      fileOperationBusy: fileSession !== null, saveUnavailable });
    return true;
  }
  function replaceFrameLocation(target: string, token: RuntimeSessionToken | null) {
    if (frame.isConnected === false) throw new RuntimeSessionSupersededError();
    if (token) {
      if (target === 'about:blank') assertOwned(token);
      else assertCurrent(token);
    }
    if (target !== 'about:blank') {
      const url = new URL(target);
      if (!token || !['http:', 'https:'].includes(url.protocol) || url.origin !== origin ||
          url.href !== snapshot.source || url.searchParams.get(RUNTIME_EPOCH_QUERY_PARAMETER) !== String(token.id)) {
        throw new Error('Invalid Runtime replacement navigation');
      }
    }
    const runtime = frame.contentWindow;
    if (!runtime) throw new Error('Runtime iframe browsing context is unavailable');
    // Replace the active child history slot for both launch and retirement.
    // Setting/removing iframe.src appends joint-history entries in Chrome, so
    // Back can otherwise navigate the child while leaving the Launcher route
    // and a retired Runtime epoch active.
    runtime.location.replace(target);
  }
  function runtimeIdentity(token: RuntimeSessionToken) {
    assertCurrent(token);
    const runtime = frame.contentWindow;
    if (!runtime) throw new RuntimeSessionSupersededError();
    try {
      const current = new URL(runtime.location.href);
      if (current.origin !== origin || current.href !== snapshot.source ||
          current.searchParams.get(RUNTIME_EPOCH_QUERY_PARAMETER) !== String(token.id) ||
          (runtimeDocument && runtime.document !== runtimeDocument)) throw new RuntimeSessionSupersededError();
      return { runtime, document: runtime.document };
    } catch { throw new RuntimeSessionSupersededError(); }
  }
  function openRoomSocket(epoch: number, url: string, serial: number): WebSocket {
    const token = sessions.current();
    if (!token || token.id !== epoch || !snapshot.launched || snapshot.runtimeVariant !== 'multiplayer')
      throw new RuntimeSessionSupersededError();
    const {runtime} = runtimeIdentity(token);
    if (runtime.__eaglerRoomHud?.openRoomSocket) return runtime.__eaglerRoomHud.openRoomSocket(url, serial);
    if (!runtime.WebSocket) throw new Error('Room socket is unavailable in the game document');
    return new runtime.WebSocket(url);
  }
  function fail(error: unknown) {
    invalidateFileSession();
    rejectPending(error);
    update({ phase: 'error', error: errorText(error), progress: null });
  }
  function waitFor(kind: Waiter['kind'], token: RuntimeSessionToken, timeout: number): Promise<void> {
    assertCurrent(token);
    if (kind === 'ready' ? snapshot.ready : snapshot.firstFrame) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { token, kind, resolve, reject, timer: timers.setTimeout(() => {
        waiters.delete(waiter); reject(new RuntimeWaitTimeoutError(kind, options.translate(kind === 'first-frame' ? 'runtime.firstFrameLate' : snapshot.generationId ? 'runtime.localLoadTimeout' : 'runtime.gameLoadTimeout')));
      }, timeout) };
      waiters.add(waiter);
    });
  }
  function settle(kind: Waiter['kind']) {
    for (const waiter of waiters) if (waiter.kind === kind && sessions.isCurrent(waiter.token)) {
      waiters.delete(waiter); timers.clearTimeout(waiter.timer); waiter.resolve();
    }
  }
  function send<C extends RuntimeProtocolCommand>(command: C, payload: RuntimeCommandPayloads[C], timeout = options.timeouts?.command ?? 15_000): Promise<RuntimeResponseMessage> {
    const token = sessions.current();
    const runtime = frame.contentWindow;
    if (!token || !snapshot.ready || !runtime || disposed) return Promise.reject(new Error(options.translate('runtime.notReady')));
    try { runtimeIdentity(token); } catch (error) { return Promise.reject(error); }
    const request = `runtime-${token.id}-${++requestSerial}`;
    return new Promise((resolve, reject) => {
      const expire = () => { pending.delete(request); reject(new Error(options.translate('runtime.operationTimeout', {command}))); };
      const item: PendingRequest = { token, resolve, reject, timer: timers.setTimeout(expire, timeout) };
      if (command === 'configure') {
        const loaded = new Map<string, number>();
        item.progress = (mode, bytes) => {
          if (!Number.isFinite(bytes) || bytes <= (loaded.get(mode) ?? 0)) return;
          loaded.set(mode, bytes); timers.clearTimeout(item.timer); item.timer = timers.setTimeout(expire, timeout);
        };
      }
      pending.set(request, item);
      try {
        // Envelope fields always win, including over untyped configure payloads.
        runtime.postMessage({ ...payload, protocol: HOST_PROTOCOL, game: snapshot.game, epoch: token.id, command, request }, origin);
      } catch (error) { timers.clearTimeout(item.timer); pending.delete(request); reject(error); }
    });
  }
  const th128Languages = new WeakMap<RuntimeSessionToken, Th128CloudLanguage>();
  const th075Remote = new WeakMap<RuntimeSessionToken, boolean>();
  const th128PreviewPrograms = new WeakMap<RuntimeSessionToken, string>();
  const provideData: NonNullable<RuntimeHost['__eaglerPrepareManagedRuntimeDataV1']> = async request => {
    const token = sessions.current();
    if (!token || request?.epoch !== token.id) throw new RuntimeSessionSupersededError();
    const generation = generations.resolve(request);
    const before = runtimeIdentity(token);
    const packageRequested = request.packageVersion !== undefined;
    const previewProgram = th128PreviewPrograms.get(token);
    if (packageRequested && (request.packageVersion !== TH128_PACKAGE_VERSION || String(token.game) !== 'th128' ||
        (token.runtimeVariant !== 'normal' && (!previewProgram || snapshot.codeGeneration !== previewProgram)) ||
        new URL(before.runtime.location.href).searchParams.get('managedPackage') !== '1')) {
      throw new RuntimeSessionSupersededError();
    }
    const checkPackageOwner = () => {
      const after = runtimeIdentity(token);
      if (after.runtime !== before.runtime || after.document !== before.document ||
          generations.resolve({game: token.game, generation: generation.id}) !== generation) throw new RuntimeSessionSupersededError();
    };
    try {
      if (packageRequested) return await provideTh128ManagedPackage({generation, epoch: token.id, checkCurrent: checkPackageOwner,
        readData: deps.readData, readResource: deps.readResource, cloudLanguage: th128Languages.get(token)});
      const result = await deps.readData(generation, {preferBlob: (token.game === 'th14' || token.game === 'th075') && request.preferBlob === true});
      if (isTh075Resources(generation)) {
        if (request.th075Resources !== 1) throw Error('Update the th075 Runtime to load independent resources');
        const resources = await openTh075ManagedResources(generation,{readData:async()=>result,readResource:deps.readResource,
          baseUrl,checkCurrent:checkPackageOwner,fetchImpl:(input,init)=>{
            if(!th075Remote.get(token))throw Error('Missing th075 resource must be imported locally');
            return network.resourceFetch(input,init,packageNetworkMetadata('th075',input,baseUrl,options.translate));
          }});
        checkPackageOwner();return {...result,th075Resources:resources};
      }
      const after = runtimeIdentity(token);
      if (after.runtime !== before.runtime || after.document !== before.document) throw new RuntimeSessionSupersededError();
      return result;
    } catch (error) {
      if (packageRequested) checkPackageOwner();
      assertCurrent(token);
      // Surface failures directly to readiness; older shells only log rejection.
      const failure = new GameDataAcquisitionError(errorText(error), {cause: error});
      fail(failure); throw failure;
    }
  };
  const provideMusic: NonNullable<RuntimeHost['__eaglerReadRuntimeMusicV1']> = async request => {
    const token=sessions.current(), plan=preparedPlan;
    if(!token||request?.epoch!==token.id||!plan||!launchRequested||closing)throw new RuntimeSessionSupersededError();
    const generation=generations.resolve(request), before=runtimeIdentity(token);
    const path=request.path, entry=plan.deferredOgg && Object.hasOwn(plan.deferredOgg,path)?plan.deferredOgg[path]:null;
    if(!entry)throw new Error(options.translate('runtime.resourceDamaged',{path}));
    request.signal?.throwIfAborted();
    let buffer=entry.id?(await deps.readResource(generation,entry.id))?.buffer:undefined;
    if(!buffer&&entry.url){
      const response=await network.fetch(entry.url,{signal:request.signal},packageNetworkMetadata(plan.game,entry.url,baseUrl,options.translate));
      if(response.ok)buffer=await response.arrayBuffer();
    }
    if(!buffer||entry.bytes&&buffer.byteLength!==entry.bytes||entry.sha256&&await sha256Hex(buffer)!==entry.sha256.toLowerCase())
      throw new Error(options.translate('runtime.resourceDamaged',{path}));
    const after=runtimeIdentity(token);
    if(after.document!==before.document||preparedPlan!==plan||closing)throw new RuntimeSessionSupersededError();
    request.signal?.throwIfAborted();
    return buffer;
  };
  function onMessage(event: MessageEvent) {
    const token = sessions.current();
    if (!token || !snapshot.game || event.origin !== origin || event.source !== frame.contentWindow) return;
    if (frame.isConnected === false) { disposeDetachedFrame(); return; }
    const message = parseRuntimeInboundMessage(event.data, snapshot.game, token.id);
    if (!message) return;
    if (snapshot.saveUnavailable) return; // A cleanup-only epoch cannot become command-ready again.
    if (snapshot.ready) {
      try { runtimeIdentity(token); }
      catch { reset('error', 'Runtime document was replaced', null, 'Runtime document was replaced; unsaved progress may be lost'); return; }
    }
    if (isRuntimeResponseMessage(message)) {
      const item = pending.get(message.request);
      if (!item || !sessions.isCurrent(item.token)) return;
      pending.delete(message.request); timers.clearTimeout(item.timer);
      if (message.ok) item.resolve(message);
      else {
        const error = new RuntimeOperationError(typeof message.error === 'string' ? message.error : options.translate('runtime.operationFailed'));
        if (Number.isInteger(message.errno)) error.errno = Number(message.errno);
        item.reject(error);
      }
      return;
    }
    if (message.event === 'thprac-session') return;
    const inputWait = message.event === 'runtime-info' && message.netplayInputWaiting !== undefined;
    if (inputWait &&
        (typeof message.netplayInputWaiting !== 'boolean' || message.launchSerial === undefined ||
          !roomReturnContext || roomReturnContext.spectator)) return;
    // A retained document can play several runs. Untagged exits retire the
    // document itself, while older games may report a match without a serial.
    if (message.event === 'runtime-info' && runtimeMatch(message) &&
        (!launchRequested || snapshot.matchLaunchSerial && message.launchSerial === undefined)) return;
    if ((message.event === 'room-menu' ||
        (message.event === 'runtime-info' || message.event === 'exit') && message.launchSerial !== undefined) &&
        (!launchRequested || !snapshot.roomReturnSupported && !inputWait || message.launchSerial !== roomLaunchSerial)) return;
    if (message.event === 'first-frame' && (!launchRequested || snapshot.firstFrame ||
        (snapshot.roomReturnSupported || roomReturnContext) && message.launchSerial !== roomLaunchSerial)) return;
    const eventContext = Object.freeze({epoch: token.id, fileOnly: snapshot.fileOnly});
    if (message.event === 'ready' && !snapshot.ready) {
      let runtime: RuntimeWindow;
      try {
        assertSoloWriter();
        const identity = runtimeIdentity(token);
        runtime = identity.runtime;
        runtimeDocument = identity.document;
      }
      catch (error) { fail(error); return; }
      if (snapshot.temporarySave &&
          (message.temporarySave !== true || message.temporarySaveVersion !== 1)) {
        fail(new RuntimeSaveBusyError(options.translate('room.saveInUse')));
        return;
      }
      if (!snapshot.fileOnly) {
        try { audioMix.attach(runtime, token.game); }
        catch (error) { audioMix.detach(); warn(error); }
      }
      // A retained program may not check the lease at the end of its IDBFS
      // scan. Keep the first writer usable and warn before play in that case.
      const legacySaveRisk = token.runtimeVariant === 'multiplayer' && !!saveWriter && !saveWriter.nativeLock && !snapshot.fileOnly && !guardedSaves.has(token);
      update({ ready: true, legacySaveRisk, roomPreviewSupported: message.roomPreview === true,
        roomReturnSupported: message.roomReturn === true, matchLaunchSerial: message.matchLaunchSerial === true }); settle('ready');
    } else if (message.event === 'first-frame') {
      const preview = th128PreviewPrograms.has(token);
      const path = message.th128RoomPath;
      if (preview && (!roomReturnContext || !snapshot.roomReturnSupported ||
          (roomReturnContext.spectator ? path !== 'spectator-relay' : path !== 'rtc' && path !== 'relay'))) return;
      clearFirstFrameWatchdog();
      update({ firstFrame: true, firstFrameTimedOut: false, ...(preview ? {th128RoomPath: path} : {}) }); settle('first-frame');
    } else if (message.event === 'runtime-info') {
      const { protocol: _protocol, game: _game, epoch: _epoch, event: _event, ...info } = message;
      // Reports are partial: an Adonis timing report must not erase renderer.
      const next = { ...snapshot.runtimeInfo };
      for (const [key, value] of Object.entries(info)) if (value !== undefined) next[key] = value;
      if (typeof info.renderer !== 'string') {
        if (snapshot.runtimeInfo.renderer !== undefined) next.renderer = snapshot.runtimeInfo.renderer;
        else delete next.renderer;
      }
      update({ runtimeInfo: Object.freeze(next), ...(info.netplayTiming !== undefined ? { netplayTiming: info.netplayTiming } : {}) });
    } else if (message.event === 'transfer') {
      for (const item of pending.values()) item.progress?.(String(message.mode ?? ''), Number(message.loaded));
      update({ progress: Object.freeze({ ...message }) });
    } else if (message.event === 'audio-health') {
      audioMix.refresh();
    }
    else if (message.event === 'error') {
      // Main emits a diagnostic plus runtime-error for readiness/frame waiters.
      // It is not an engine-exit event: retain the live writer and unrelated
      // save/file RPCs until their own authenticated reply or timeout.
      const error = new Error(errorText(message.error || options.translate('runtime.startFailed')));
      update({error: error.message});
      for (const waiter of [...waiters]) {
        timers.clearTimeout(waiter.timer); waiters.delete(waiter); waiter.reject(error);
      }
    }
    else if (message.event === 'room-menu' && snapshot.roomReturnSupported && message.launchSerial === roomLaunchSerial) {
      // The peer can close the data channel before our own acknowledgement.
      // Keep the run alive for retries, remembering that this engine has saved
      // and presented already. A later launch must still return on its own.
      if (roomReturnContext && options.deferRoomMenu?.(roomReturnContext)) {
        presentedRoomMenu = roomReturnContext;
        return;
      }
      void completeRoomReturn(token).then(() => {
        assertCurrent(token);
        if (message.launchSerial !== roomLaunchSerial) return;
        options.onEvent?.(message, eventContext);
        for (const listener of eventListeners) listener(message);
      }).catch(error => {if (sessions.isCurrent(token)) reset('error', errorText(error));});
      return;
    }
    else if (message.event === 'exit') {
      // Runtime has already exited; no sync receiver remains, but failure must
      // not become a successful close merely because the frame was removed.
      const success = message.status === 'success' && (message.code === undefined || message.code === 0);
      const saveRisk = !success && snapshot.ready ? 'Runtime exited abnormally; unsaved progress may be lost' : null;
      const exit = Object.freeze({...message});
      if (success && snapshot.launched && !snapshot.fileOnly && saveWriter?.olderTabs && options.confirmLegacyQuit) {
        // Title Quit saves and stops the engine before notifying the parent.
        // Retain the document solely for close(), with both locks still held.
        invalidateFileSession();
        rejectPending(new RuntimeSessionSupersededError());
        update({phase: 'exited', exit, ready: false, launched: false, saveUnavailable: true});
        closeStep?.abort();
      } else {
        reset(success ? 'exited' : 'error', success ? null : 'Runtime exited abnormally', exit, saveRisk);
      }
    }
    options.onEvent?.(message, eventContext);
    // Consumers only see messages already authenticated against the current
    // frame, origin, game, epoch and document identity above.
    for (const listener of eventListeners) listener(message);
  }
  const onLoad: EventListener = () => {
    const token = sessions.current();
    if (!token || !snapshot.ready) return;
    try { runtimeIdentity(token); }
    catch { reset('error', 'Runtime document was replaced', null, 'Runtime document was replaced; unsaved progress may be lost'); }
  };
  async function retain(token: RuntimeSessionToken, generation: InstalledPackageGeneration) {
    const id = runtimeLeaseId(token.game, token.runtimeVariant, token.id);
    await deps.retainGeneration(token.game, generation.id, { leaseId: id });
    if (!sessions.isCurrent(token)) {
      await deps.releaseGeneration(id); throw new RuntimeSessionSupersededError();
    }
    generations.bind(token.game, generation);
    lease = { id, timer: timers.setInterval(() => {
      if (!sessions.isCurrent(token)) return;
      void deps.retainGeneration(token.game, generation.id, { leaseId: id }).then(() => {
        // A completed stale heartbeat must not resurrect a released lease.
        if (!sessions.isCurrent(token)) return deps.releaseGeneration(id);
      }).catch(warn);
    }, options.timeouts?.lease ?? 300_000) };
  }
  let localResourceProgress: {epoch: number; revision: string; started: number; loaded: number; completed: Set<string>} | null = null;
  function emitLocalResourceProgress(token: RuntimeSessionToken, generation: InstalledPackageGeneration, phase: 'initial' | 'remaining') {
    if (!options.onLocalResourceProgress) return;
    runtimeIdentity(token);
    if (!localResourceProgress || localResourceProgress.epoch !== token.id || localResourceProgress.revision !== generation.descriptor.revision) {
      localResourceProgress = {epoch: token.id, revision: generation.descriptor.revision, started: performance.now(), loaded: 0, completed: new Set()};
    }
    const product = token.runtimeVariant === 'multiplayer' && token.game === 'th05' ? 'th05mp' : undefined;
    const ids = runtimeOggFileIds(generation.descriptor, product).filter(id => !!generation.files[id]?.objectId);
    const total = ids.reduce((sum, id) => sum + (Number(generation.descriptor.files[id]?.bytes) || 0), 0);
    options.onLocalResourceProgress({epoch: token.id, game: generation.game, generationId: generation.id, phase,
      loaded: localResourceProgress.loaded, total, completed: localResourceProgress.completed.size, files: ids.length,
      speed: localResourceProgress.loaded / Math.max((performance.now() - localResourceProgress.started) / 1000, 0.1)});
  }
  function noteLocalResource(token: RuntimeSessionToken, generation: InstalledPackageGeneration, id: string, bytes: number, phase: 'initial' | 'remaining') {
    if (!options.onLocalResourceProgress) return;
    if (!localResourceProgress || localResourceProgress.epoch !== token.id) emitLocalResourceProgress(token, generation, phase);
    if (localResourceProgress && !localResourceProgress.completed.has(id)) {
      localResourceProgress.loaded += bytes; localResourceProgress.completed.add(id);
    }
    emitLocalResourceProgress(token, generation, phase);
  }
  function executableResource(plan: RuntimePlan, id: string, source: string, target: string): boolean {
    return (PRODUCT_GAMES[plan.game].dataProvider !== 'original-files' &&
      (id === 'game-data' || id === plan.generation?.descriptor.runtimeRequirement?.dataFile)) ||
      /\.(?:html|m?js|wasm)$/i.test(source) || /\.(?:html|m?js|wasm)$/i.test(target);
  }
  function usesResourceMessages(game: GameId): boolean {
    const product = PRODUCT_GAMES[game];
    return 'runtimeResourceTransport' in product && product.runtimeResourceTransport === 'resources';
  }
  let resourceMessageTail = Promise.resolve();
  function installResourceMessage(resource: {buffer: ArrayBuffer; path: string}, sha256: string | undefined, check: () => void) {
    const task = resourceMessageTail.then(async () => {
      check();
      const url = URL.createObjectURL(new Blob([resource.buffer]));
      try {
        check();
        const digest = sha256?.toLowerCase() ?? await sha256Hex(resource.buffer); check();
        await send('resources', {resources: [{url, path: resource.path, bytes: resource.buffer.byteLength,
          sha256: digest}]}, options.timeouts?.configure ?? 120_000);
        check();
      } finally {URL.revokeObjectURL(url);}
    });
    resourceMessageTail = task.catch(() => {});
    return task;
  }
  async function installResources(token: RuntimeSessionToken, plan: RuntimePlan, extensionGuard?: () => void, localProgress = true) {
    const generation = plan.resourceGeneration ?? plan.generation;
    extensionGuard?.();
    if (!plan.resourceFileIds?.length) return;
    if (!generation || !plan.generation) throw new Error('Managed resources require a Package generation');
    const before = runtimeIdentity(token), messages = usesResourceMessages(plan.game);
    const fs = before.runtime.FS ?? before.runtime.Module?.FS;
    if (!messages && !fs) throw new Error(options.translate('runtime.offlineFsUnavailable'));
    let failed = false, next = 0;
    const check = () => {
      if (failed) throw new RuntimeSessionSupersededError();
      extensionGuard?.();
      const after = runtimeIdentity(token);
      if (after.runtime !== before.runtime || after.document !== before.document) throw new RuntimeSessionSupersededError();
    };
    const legacyTargets=new Set<string>();
    const legacy=isLegacyPreloadPackage(generation);
    if (legacy) {
      const overrides=new Map<string,Blob>(), primary=generation.descriptor.runtimeRequirement!.dataFile;
      for (const id of generation.descriptor.base.files) {
        const path=generation.descriptor.files[id]?.target;
        if (id===primary || !/\.(dat|png)$/i.test(path)) continue;
        const resource=await deps.readResource(generation,id);check();
        if (resource) overrides.set(path,new Blob([resource.buffer]));
      }
      const loaded=await deps.readData(generation);check();
      const decoded=await readPreloadOriginalFiles(plan.game,new Blob([loaded.buffer!]),overrides);check();
      for (const [path,blob] of decoded) {
        const buffer=await blob.arrayBuffer();check();
        await installResourceMessage({path,buffer},undefined,check);
        legacyTargets.add(path);
      }
    }
    const installOne = async (id: string) => {
      try {
        check();
        const declaration = generation.descriptor.files[id];
        if (legacy && (id===generation.descriptor.runtimeRequirement?.dataFile || legacyTargets.has(declaration?.target))) return;
        if (!declaration || executableResource(plan, id, declaration.source, declaration.target)) throw new Error(`Not a managed Runtime resource: ${id}`);
        const resource = await deps.readResource(generation, id); check();
        if (!resource || resource.path !== declaration.target || ((extensionGuard || messages) && resource.buffer.byteLength <= 0) ||
            (declaration.bytes != null && resource.buffer.byteLength !== Number(declaration.bytes))) throw new Error(options.translate('runtime.resourceDamaged', {path: declaration.target}));
        if ((extensionGuard || messages) && declaration.sha256 && await sha256Hex(resource.buffer) !== declaration.sha256.toLowerCase()) throw new Error(options.translate('runtime.resourceDamaged', {path: declaration.target}));
        check();
        if (messages) await installResourceMessage(resource, declaration.sha256, check);
        else {
          const slash = resource.path.lastIndexOf('/');
          if (slash > 0) fs!.mkdirTree(resource.path.slice(0, slash));
          fs!.writeFile(resource.path, new Uint8Array(resource.buffer), {canOwn: true});
        }
        check();
        if (extensionGuard && localProgress) noteLocalResource(token, generation, id, resource.buffer.byteLength, 'remaining');
      } catch (error) {failed = true; throw error;}
    };
    if (extensionGuard && localProgress) emitLocalResourceProgress(token, generation, 'remaining');
    const worker = async () => {while (!failed && next < plan.resourceFileIds!.length) await installOne(plan.resourceFileIds![next++]);};
    await Promise.all(Array.from({length: Math.min(extensionGuard ? 2 : 1, plan.resourceFileIds.length)}, worker));
  }
  function localOggIds(plan: RuntimePlan): string[] {
    if (!plan.localOgg) return [];
    if (!plan.generation) throw new Error('Local OGG requires a Package generation');
    const generation = plan.resourceGeneration ?? plan.generation;
    const product = plan.runtimeVariant === 'multiplayer' && plan.game === 'th05' ? 'th05mp' : undefined;
    const ids = [...plan.localOgg.fileIds], allowed = new Set(runtimeOggFileIds(generation.descriptor, product));
    if (plan.configure.music !== 'ogg' || !ids.length || new Set(ids).size !== ids.length || ids.some(id => {
      const declaration = generation.descriptor.files[id], ref = generation.files[id];
      return !allowed.has(id) || generation.descriptor.base.files.includes(id) || !declaration?.target ||
        executableResource(plan, id, declaration.source, declaration.target) || !ref?.objectId || ref.revision !== declaration.revision;
    })) throw new Error(options.translate('runtime.localOggDescriptorInvalid'));
    // The validated descriptor owns target paths. Historical descriptors may
    // use custom mounts and omit byte length/hash; do not invent a new format.
    return ids;
  }
  async function installLocalOgg(token: RuntimeSessionToken, plan: RuntimePlan, ids: readonly string[]) {
    const generation = plan.resourceGeneration ?? plan.generation;
    if (!generation) throw new Error('Local OGG requires a Package generation');
    const before = runtimeIdentity(token), messages = usesResourceMessages(plan.game);
    const fs = before.runtime.FS ?? before.runtime.Module?.FS;
    if (!messages && !before.runtime.Module) throw new Error('Runtime music selection is unavailable');
    if (!messages && !fs) throw new Error(options.translate('runtime.offlineFsUnavailable'));
    let failed = false, next = 0;
    const check = () => {
      if (failed) throw new RuntimeSessionSupersededError();
      const after = runtimeIdentity(token);
      if (after.runtime !== before.runtime || after.document !== before.document) throw new RuntimeSessionSupersededError();
    };
    const installOne = async (id: string) => {
      try {
        check(); const declaration = generation.descriptor.files[id];
        let resource: Awaited<ReturnType<typeof deps.readResource>>;
        try {resource = await deps.readResource(generation, id);}
        catch (error) {
          check();
          if (error instanceof Error && error.name === 'AbortError') throw error;
          throw new LocalOggBytesError(errorText(error), {cause: error});
        }
        check();
        if (resource && resource.path !== declaration.target) throw new Error(options.translate('runtime.localOggDescriptorInvalid'));
        if (!resource || resource.buffer.byteLength <= 0 ||
            (declaration.bytes != null && resource.buffer.byteLength !== Number(declaration.bytes)) ||
            (declaration.sha256 && await sha256Hex(resource.buffer) !== declaration.sha256.toLowerCase())) {
          check(); throw new LocalOggBytesError(options.translate('runtime.resourceDamaged', {path: declaration.target}));
        }
        // Hashing is asynchronous too: cancelled/sibling-failed reads cannot
        // write into a replaced document or revive a failed transfer.
        check();
        if (messages) await installResourceMessage(resource, declaration.sha256, check);
        else {
          const slash = declaration.target.lastIndexOf('/');
          if (slash > 0) fs!.mkdirTree(declaration.target.slice(0, slash));
          fs!.writeFile(declaration.target, new Uint8Array(resource.buffer), {canOwn: true});
        }
        check();
        noteLocalResource(token, generation, id, resource.buffer.byteLength, 'initial');
      } catch (error) {failed = true; throw error;}
    };
    emitLocalResourceProgress(token, generation, 'initial');
    const worker = async () => {while (!failed && next < ids.length) await installOne(ids[next++]);};
    await Promise.all(Array.from({length: Math.min(2, ids.length)}, worker));
    check();
    // Message-based adapters select music in configure and own their resource
    // store; they do not expose Emscripten's global Module/FS objects.
    if (!messages) runtimeIdentity(token).runtime.Module!.touhouMusicMode = 'ogg';
  }
  /** The only progressive OGG resource attachment boundary. Same-revision
   * optional bytes never replace active DATA/code generation or the save owner. */
  function extendOggResources(epoch: number, input: InstalledPackageGeneration, fileIds: readonly string[], presentation: {localProgress?: boolean} = {}): Promise<void> {
    const token = sessions.current(), original = preparedPlan;
    if (!token || token.id !== epoch || !original?.generation) return Promise.reject(new RuntimeSessionSupersededError());
    const loadedGeneration = original.generation;
    const generation = structuredClone(input), ids = [...new Set(fileIds)];
    const guard = () => {
      assertCurrent(token); runtimeIdentity(token);
      if (preparedPlan?.generation !== loadedGeneration || preparedPlan.configure.music !== 'ogg' || closing || fileClosing || fileSession ||
          !(snapshot.launched && ['running', 'launching'].includes(snapshot.phase) ||
            snapshot.roomPreview && ['prepared', 'configuring', 'launching'].includes(snapshot.phase))) throw new RuntimeSessionSupersededError();
    };
    try {
      guard();
      if (generation.game !== original.game || generation.descriptor.game !== original.game ||
          generation.descriptor.revision !== loadedGeneration.descriptor.revision) throw new Error('OGG generation revision changed');
      const originalFiles = loadedGeneration.descriptor.files;
      const same = (id: string) => ['revision', 'source', 'target', 'bytes', 'sha256'].every(key =>
        generation.descriptor.files[id]?.[key] === originalFiles[id]?.[key]);
      if (!loadedGeneration.descriptor.base.files.every(same)) throw new Error('OGG extension changed the Package base');
      const product = original.runtimeVariant === 'multiplayer' && original.game === 'th05' ? 'th05mp' : undefined;
      const allowed = new Set(runtimeOggFileIds(loadedGeneration.descriptor, product));
      if (!ids.length || ids.some(id => {
        const declaration = originalFiles[id], ref = generation.files[id];
        return !allowed.has(id) || !same(id) || !declaration?.target || !ref?.objectId || ref.revision !== declaration.revision ||
          loadedGeneration.descriptor.base.files.includes(id) || executableResource(original, id, declaration.source, declaration.target);
      })) throw new Error('Only unchanged descriptor OGG resources may extend this Runtime');
    } catch (error) {return Promise.reject(error);}
    const task = oggExtensionTail.then(async () => {
      guard();
      const leaseId = `ogg-${token.game}-${token.id}-${Math.random().toString(36).slice(2)}`;
      try {
        await deps.retainGeneration(token.game, generation.id, {leaseId}); guard();
        await installResources(token, {...original, generation, resourceGeneration: generation, resourceFileIds: ids}, guard, presentation.localProgress !== false); guard();
      } finally {await deps.releaseGeneration(leaseId);}
    });
    oggExtensionTail = task.catch(() => {});
    return task;
  }
  function prepare(input: RuntimePlan, signal?: AbortSignal): Promise<RuntimeSnapshot> { return prepareOwned(input, undefined, undefined, undefined, signal); }
  // Only this closure can supply a genuine held file owner; the public API has
  // no boolean/option that can bypass lifecycle exclusivity.
  async function prepareOwned(input: RuntimePlan, fileOwner?: FileSessionOwner, checkOwner?: PreflightOwner,
    onReady?: RuntimeReadyContinuation, signal?: AbortSignal): Promise<RuntimeSnapshot> {
    if (signal?.aborted) throw new RuntimeSessionSupersededError();
    if (disposed) throw new Error('Runtime service is disposed');
    if (preflight && preflight !== checkOwner) throw new Error('Wait for the multiplayer game check to finish');
    if (input.configure.options?.multiplayerPreflight && !checkOwner) throw new Error('Multiplayer preflight requires the game-check owner');
    if (frame.isConnected === false) { disposeDetachedFrame(); throw new RuntimeSessionSupersededError(); }
    if (fileOwner && (fileOwner !== fileSession || fileOwner.invalidated || !fileOwner.restarting)) throw new RuntimeSessionSupersededError();
    // A migration reload keeps the writer while the old document retires.
    // There is no session token during that wait, but preparation still owns it.
    if (sessions.current() || saveWriter || closing || (fileClosing && fileOwner !== fileSession) || (fileSession && fileOwner !== fileSession)) throw new Error('Close the current Runtime before preparing another');
    if (!isGameId(input.game)) throw new Error('Invalid Runtime game');
    if (input.generation && (!input.generation.id || input.generation.game !== input.game || input.generation.descriptor.game !== input.game)) throw new Error('Invalid Runtime package generation');
    if (!input.generation) {
      directPreloadRuntimeUrl(input, baseUrl);
      if (input.resourceGeneration || input.resourceFileIds?.length || input.localOgg) throw new Error('Unmanaged preload cannot claim managed Package resources');
    }
    if (input.runtimeVariant !== 'normal' && input.runtimeVariant !== 'multiplayer') throw new Error('Invalid Runtime variant');
    const source = new URL(input.entry, baseUrl);
    if (source.origin !== origin) throw new Error('Runtime must share the Launcher origin');
    // Isolate asynchronous preparation from caller mutation of the plan/config.
    let plan = structuredClone(input);
    const agreement = plan.multiplayerProgram?.agreed === true;
    if (agreement) {
      const expected = plan.multiplayerProgram?.generation;
      if (checkOwner || plan.fileOnly || plan.runtimeVariant !== 'multiplayer' || !plan.generation ||
          !expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error(options.translate('multiplayer.runtimeVersionMismatch'));
      if (plan.configure.options?.netplayMode === 'lan') {
        const requested = new URL(String(plan.configure.options.netplayUrl)).searchParams.getAll('runtimeGeneration');
        if (requested.length !== 1 || requested[0] !== expected) throw new Error(options.translate('multiplayer.runtimeVersionMismatch'));
      }
    }
    const th128PreviewGeneration = String(plan.game) === 'th128' && plan.runtimeVariant === 'multiplayer'
      ? requireTh128MultiplayerPreview(plan, baseUrl) : null;
    if (th128PreviewGeneration) {
      if (plan.multiplayerProgram?.generation !== undefined && plan.multiplayerProgram.generation !== th128PreviewGeneration)
        throw new Error('TH128 multiplayer agreed Runtime generation does not match the preview');
      if (plan.configure.options?.netplayMode === 'lan')
        requireTh128PreviewRoomGeneration(plan.configure.options.netplayUrl, th128PreviewGeneration, plan.runtimeHost);
    }
    if (plan.generation && !plan.publishedRuntime && !liveRuntimeEntryAuthorized(plan, baseUrl)) throw new Error('Live Runtime requires canonical catalog or validated Host authority');
    if (String(plan.game) === 'th128') requireTh128BasePackage(plan.generation, plan.th128CloudLanguage);
    const ticket = ++operation;
    const assertTicket = () => { if (disposed || ticket !== operation) throw new RuntimeSessionSupersededError(); };
    const assertOperation = () => { assertTicket(); assertSoloWriter(); };
    const product = PRODUCT_GAMES[plan.game];
    const saveProduct = plan.runtimeVariant === 'multiplayer' ? multiplayerProductIdForGame(plan.game) ?? plan.game : plan.game;
    let oggIds = localOggIds(plan);
    const excluded: string[] = [];
    const saveKey = host.navigator ? runtimeSaveKey(plan.game, plan.runtimeVariant) : null;
    const explicitOwner = allowsTemporarySolo(plan.game);
    const soloCopy = plan.runtimeVariant === 'normal' && explicitOwner;
    const busyMessage = plan.runtimeVariant === 'normal' ? 'cloudSave.sameBrowserActive' : 'room.saveInUse';
    let temporarySave = soloCopy && options.temporarySolo?.(plan.game) ? true : undefined;
    let migration: FirstSaveMigration | null = null;
    async function migrationQuery<T>(task: Promise<T>) {
      try {return await saveQuery(task, signal, 'cloudSave.migrationCheckTimeout');}
      finally {assertOperation();}
    }
    function discardDocument(owner: RuntimeSessionToken, reason: unknown) {
      replaceFrameLocation('about:blank', owner);
      audioMix.retire();
      finishProgramTransfers(owner.id); sessions.clear(); generations.clear(); releaseLease(); rejectPending(reason);
      saveMount?.discard();
      saveMount = null;
      runtimeDocument = null;
    }
    async function checkMigration(owner: RuntimeSessionToken) {
      if (!migration || !saveWriter) return false;
      const writer = saveWriter;
      const ids = await migrationQuery(migration.conflicts());
      assertOperation(); assertCurrent(owner);
      if (!ids.length) return false;
      if (!options.confirmLegacyMigration) throw new RuntimeSaveBusyError(options.translate('cloudSave.sameBrowserActive'));
      const linked = linkAbortSignals(writer.signal, signal);
      try {
        const confirmed = await options.confirmLegacyMigration(plan.game, linked.signal);
        assertOperation(); assertCurrent(owner);
        if (!confirmed || linked.signal.aborted) throw new RuntimeSessionSupersededError();
        migration.confirm(ids);
        return true;
      } finally {linked.dispose();}
    }
    let token: RuntimeSessionToken | null = null;
    const abort = () => {
      // The ticket spans both mounts and the blank frame between them.
      if (token && ticket === operation && !launchRequested && !closing) {
        try {cancel();} catch (error) {warn(error);}
      }
    };
    signal?.addEventListener('abort', abort, {once: true});
    try {
      for (;;) {
        // A warning or frame retirement callback may cancel a pending retry.
        assertTicket();
        terminalLossEpoch = null;
        token = sessions.begin({ game: plan.game, runtimeVariant: plan.runtimeVariant,
          generationId: plan.generation?.id ?? null, revision: plan.generation?.descriptor.revision ?? null });
        if (plan.th128CloudLanguage) th128Languages.set(token, plan.th128CloudLanguage);
        if (plan.game === 'th075') th075Remote.set(token,plan.th075ResourcesRemote===true);
        if (checkOwner) {checkOwner.epoch = token.id; preflightEpoch = token.id;}
        update({ ...initialSnapshot(), fileOperationBusy: fileSession !== null, fileOnly: plan.fileOnly === true, phase: 'loading', game: plan.game, epoch: token.id,
          runtimeVariant: plan.runtimeVariant, multiplayerPreflight: !!checkOwner,
          generationId: plan.generation?.id ?? null, saveRoot: product.storage.saveRoot,
          scoreFile: product.storage.scoreFile, configFiles: product.storage.configFiles,
          spectator: plan.configure.options?.netplaySpectator === true });
        if (retiringWriter) await waitForBlankFrame();
        assertOperation(); assertCurrent(token);
        if (plan.generation) await retain(token, plan.generation); assertOperation(); assertCurrent(token);
        let codeGeneration: string | null = null;
        let checkingSave = false;
        try {
          let entry = source.href;
          // Offline metadata can be absent while this deployment's worker still
          // owns a complete immutable program. Resolve it before navigation:
          // a worker redirect from a catalog alias changes the document URL and
          // cannot satisfy this owner's exact document/epoch binding.
          const offlineWorker = plan.localCatalogRuntime ? await options.worker : null;
          assertOperation(); assertCurrent(token);
          if (plan.generation && (plan.publishedRuntime || plan.localCatalogRuntime || offlineWorker)) {
            // Keep current main's complete-generation verification + idle-based
            // download helper. No replacement timeout or latest-file fallback.
            const progressToken = token;
            const prepared = await deps.prepareCode(entry, { baseUrl,
              fetchImpl: (input, init) => network.fetch(input, init, packageNetworkMetadata(plan.game, input, baseUrl, options.translate)),
              onProgress: progress => programProgress(progressToken, progress),
              exclude: excluded, worker: offlineWorker || options.worker,
              // Replay/file access remains usable offline. Room launches and
              // the short multiplayer check must finish current-code validation.
              ...(th128PreviewGeneration ? {requireCurrent: true, expectedGeneration: th128PreviewGeneration} :
                plan.runtimeVariant === 'multiplayer' && !plan.fileOnly &&
                (checkOwner || plan.multiplayerProgram || plan.configure.options?.netplayMode === 'lan') ? {
                  requireCurrent: true,
                  ...(agreement ? {agreedRoom:true} : {}),
                  expectedGeneration: plan.multiplayerProgram?.generation ?? (plan.configure.options?.netplayMode === 'lan'
                    ? new URL(String(plan.configure.options.netplayUrl)).searchParams.get('runtimeGeneration') ?? undefined
                    : undefined),
                } : {}) });
            assertOperation(); assertCurrent(token);
            if (th128PreviewGeneration) {
              if (prepared.generation !== th128PreviewGeneration || new URL(prepared.url, baseUrl).href !== source.href)
                throw new Error('TH128 multiplayer prepared Runtime generation does not match the preview');
              th128PreviewPrograms.set(token, th128PreviewGeneration);
            }
            entry = prepared.url; codeGeneration = prepared.generation;
            codeUpdate = prepared.checkForUpdate ? {epoch:token.id,check:prepared.checkForUpdate} : null;
          }
          if (agreement && codeGeneration !== plan.multiplayerProgram?.generation)
            throw new Error(options.translate('multiplayer.runtimeVersionMismatch'));
          const url = plan.generation
            ? new URL(managedRuntimeUrl(entry, plan.generation, plan.runtimeVariant, baseUrl)) : directPreloadRuntimeUrl(plan, baseUrl);
          if (url.origin !== origin) throw new Error('Runtime must share the Launcher origin');
          if (saveKey) {
            checkingSave = true;
            if (temporarySave === undefined) {
              const writer = await reserveSaveWriter(host, saveKey);
              try { assertOperation(); assertCurrent(token); }
              catch (error) { writer?.release(); throw error; }
              // A single-player shell can migrate and flush saves before ready.
              // Never navigate a second writable document, even without accounts.
              if (!writer && plan.runtimeVariant === 'normal' && !soloCopy)
                throw new RuntimeSaveBusyError(options.translate(busyMessage));
              saveWriter = writer;
              temporarySave = !writer;
              writer?.signal.addEventListener('abort', () => {
                // Closing a writer normally detaches it first. An unexpected
                // database close invalidates even an already-mounted backend.
                // An unguarded legacy mount can still write. Do not tell that
                // player the page has switched to a temporary copy.
                if (saveWriter !== writer || snapshot.legacySaveRisk) return;
                // Do not await a stale ready, configure or launch reply. After
                // launch ACK the running game keeps its warning and exit path.
                if (plan.runtimeVariant === 'normal' && !snapshot.launched && !snapshot.fileOnly && !closing)
                  rejectPending(new RuntimeSaveBusyError(options.translate('cloudSave.sameBrowserActive')));
                update({temporarySave: plan.runtimeVariant === 'multiplayer', saveError: options.translate('room.saveInUse')});
              }, {once: true});
              if (writer?.firstMigration) {
                migration = await migrationQuery(writer.firstMigration());
                assertOperation(); assertCurrent(token);
              }
            }
            if (saveWriter && !saveWriter.assert()) throw new RuntimeSaveBusyError(options.translate('room.saveInUse'));
            if (migration) {
              // A further legacy tab may have opened while the first question
              // was on screen. Acknowledge only the IDs the player reviewed.
              while (await checkMigration(token)) {assertOperation(); assertCurrent(token);}
              assertOperation(); assertCurrent(token);
            }
            checkingSave = false;
            url.searchParams.delete('temporarySave');
            // Older launchers expose the same signal callbacks but never
            // reserve these games. Tell the shell when it must require a
            // live grant from this exact parent and document.
            if (explicitOwner) {
              if (saveWriter) url.searchParams.set('saveOwner', '1');
              else url.searchParams.delete('saveOwner');
            }
            if (temporarySave) {
              const supported = !plan.fileOnly && await supportsTemporarySave(url,
                (input, init) => network.fetch(input, init, packageNetworkMetadata(plan.game, input, baseUrl, options.translate)), signal);
              assertOperation(); assertCurrent(token);
              if (!supported) throw new RuntimeSaveBusyError(options.translate(busyMessage));
              url.searchParams.set('temporarySave', '1');
            }
          }
          // File-only documents select their save directory at navigation and never receive configure.
          const saveLanguage = plan.fileOnly ? saveDirectoryLanguage(saveProduct, plan.configure.language ?? 'ja') : undefined;
          if (saveLanguage) url.searchParams.set('language', saveLanguage);
          if (plan.game === 'hsob' && plan.fileOnly) url.searchParams.set('fileOnly', '1');
          if (String(plan.game) === 'th128') url.searchParams.set('managedPackage', '1');
          url.searchParams.set(RUNTIME_EPOCH_QUERY_PARAMETER, String(token.id));
          update({ source: url.href, codeGeneration, saveLanguage, temporarySave: temporarySave === true });
          const ready = waitFor('ready', token, options.timeouts?.ready ?? 120_000);
          void ready.catch(() => {});
          replaceFrameLocation(url.href, token);
          await ready; assertOperation(); assertCurrent(token);
        } catch (error) {
          assertOperation(); assertCurrent(token);
          if (checkingSave || error instanceof RuntimeSaveBusyError || th128PreviewGeneration ||
              !codeGeneration || excluded.length === 2) throw error;
          excluded.push(codeGeneration);
          discardDocument(token, error);
          warn(error);
          continue;
        }
        if (!migration) break;
        const remount = await checkMigration(token);
        assertOperation(); assertCurrent(token);
        if (!remount) {
          await migrationQuery(migration.finish());
          assertOperation(); assertCurrent(token);
          break;
        }
        // A legacy tab joined during migration. It may have changed files
        // while the dialog was open. Read them into a fresh document before
        // configuring, without excluding the current program as corrupt.
        discardDocument(token, new RuntimeSessionSupersededError());
        await waitForBlankFrame();
        assertOperation();
        if (signal?.aborted) throw new RuntimeSessionSupersededError();
        // Retire the child history as on normal exit. Otherwise Back can
        // navigate to the pre-migration document while the new one is saving.
        options.onFrameRetired?.();
      }
      if (!token) throw new Error('Runtime session is unavailable');
      if (plan.fileOnly) {
        if (checkOwner || onReady) throw new Error('File-only preload cannot own gameplay preparation');
        preparedPlan = plan;
        update({phase: 'prepared', progress: null, music: null});
        return snapshot;
      }
      if (onReady) {
        assertOperation(); assertCurrent(token);
        const final = structuredClone(await onReady(token.id));
        assertOperation(); assertCurrent(token);
        if (final.game !== plan.game || final.runtimeVariant !== plan.runtimeVariant || final.entry !== plan.entry ||
            final.publishedRuntime !== plan.publishedRuntime ||
            JSON.stringify(final.multiplayerProgram) !== JSON.stringify(plan.multiplayerProgram)) throw new Error('Ready continuation changed the Runtime identity');
        if (final.configure.options?.multiplayerPreflight && !checkOwner) throw new Error('Multiplayer preflight requires the game-check owner');
        if (th128PreviewGeneration && final.configure.options?.netplayMode === 'lan')
          requireTh128PreviewRoomGeneration(final.configure.options.netplayUrl, th128PreviewGeneration, plan.runtimeHost);
        const loaded = plan.generation;
        if (!loaded && final.generation) throw new Error('Ready continuation changed preload DATA ownership');
        plan = {...final, generation: loaded, resourceGeneration: final.resourceGeneration ?? final.generation ?? undefined};
      }
      if (plan.resourceGeneration) {
        const resources = plan.resourceGeneration, loaded = plan.generation;
        if (!loaded) throw new Error('Preload Runtime cannot extend managed resources');
        if (resources.game !== loaded.game || resources.descriptor.game !== loaded.game ||
            JSON.stringify(resources.descriptor) !== JSON.stringify(loaded.descriptor) ||
            loaded.descriptor.base.files.some(id => JSON.stringify(resources.files[id]) !== JSON.stringify(loaded.files[id]))) {
          throw new Error('Ready resources changed the loaded DATA or Package declaration');
        }
      }
      if (plan.resourceGeneration && plan.resourceGeneration.id !== plan.generation?.id) {
        const resources = plan.resourceGeneration;
        const id = `runtime-resources-${token.game}-${token.id}-${Math.random().toString(36).slice(2)}`;
        await deps.retainGeneration(token.game, resources.id, {leaseId: id});
        if (!sessions.isCurrent(token)) {await deps.releaseGeneration(id);throw new RuntimeSessionSupersededError();}
        const owned = token;
        resourceLease = {id, timer: timers.setInterval(() => {
          if (!sessions.isCurrent(owned)) return;
          void deps.retainGeneration(owned.game, resources.id, {leaseId: id}).then(() => {
            if (!sessions.isCurrent(owned)) return deps.releaseGeneration(id);
          }).catch(warn);
        }, options.timeouts?.lease ?? 300_000)};
      }
      oggIds = localOggIds(plan);
      // A Back decision must finish before a late resource result configures
      // or starts the native document. Successful Close invalidates this epoch.
      if (closing) await closing;
      assertOperation(); assertCurrent(token);
      update({ phase: 'configuring', spectator: plan.configure.options?.netplaySpectator === true });
      const wire = oggIds.length && product.musicRuntime.localOggConfigureMode === 'midi-sentinel'
        ? {...plan.configure, music: 'midi' as const} : plan.configure;
      const resourcePlan = {...plan, resourceFileIds: plan.resourceFileIds?.filter(id => !oggIds.includes(id))};
      // Protocol adapters may need Package-owned fonts during configure's
      // language preparation. Deliver those base resources at native ready.
      if (usesResourceMessages(plan.game)) {
        await installResources(token, resourcePlan);
        assertOperation(); assertCurrent(token);
      }
      await send('configure', wire, options.timeouts?.configure ?? 120_000);
      assertOperation(); assertCurrent(token);
      if (!usesResourceMessages(plan.game)) await installResources(token, resourcePlan);
      assertOperation(); assertCurrent(token);
      let musicWarning: string | null = null;
      if (oggIds.length) {
        try {await installLocalOgg(token, plan, oggIds);}
        catch (error) {
          assertOperation(); assertCurrent(token); runtimeIdentity(token);
          // main uses MIDI as the native fallback sentinel even for products
          // without MIDI playback. Native installation failures share this path.
          if (!plan.localOgg?.fallbackToMidi) throw error;
          plan.configure.music = 'midi';
          plan.resourceFileIds = plan.resourceFileIds?.filter(id => !oggIds.includes(id));
          delete plan.localOgg;
          runtimeIdentity(token).runtime.Module!.touhouMusicMode = 'midi';
          musicWarning = options.translate('runtime.localOggFallbackMidi', {reason: errorText(error)});
        }
      }
      assertOperation(); assertCurrent(token);
      if (closing) await closing;
      assertOperation(); assertCurrent(token);
      preparedPlan = plan;
      const controls = structuredClone({epoch: token.id, game: plan.game, runtimeVariant: plan.runtimeVariant,
        options: plan.configure.options ?? {}, launcherControls: plan.launcherControls ?? {
          restartButtonEnabled: false, thpracTouchControlsEnabled: false, magnifierEnabled: false, touchLayout: null, touchControlOpacity: 100,
        }});
      const freeze = (value: unknown) => {if (value && typeof value === 'object') {
        for (const child of Object.values(value)) freeze(child); Object.freeze(value);
      }};
      freeze(controls); launcherControlContext = controls;
      update({ phase: 'prepared', progress: null, music: plan.configure.music, musicWarning,
        saveLanguage: saveDirectoryLanguage(saveProduct, wire.language ?? 'ja') });
      return snapshot;
    } catch (error) {
      assertTicket();
      reset('error', errorText(error)); throw error;
    } finally {signal?.removeEventListener('abort', abort);}
  }
  function prepareWithReady(input: RuntimePlan, onReady: RuntimeReadyContinuation, signal?: AbortSignal) {
    return prepareOwned(input, undefined, undefined, onReady, signal);
  }
  /** Rooms surface cached-program updates before Ready, rather than interrupting
   * a synchronized match after its launch ACK. The loaded epoch stays pinned. */
  async function checkPreparedCodeUpdate(epoch: number): Promise<boolean> {
    const pending = codeUpdate;
    if (!pending || pending.epoch !== epoch || snapshot.epoch !== epoch || snapshot.launched) return false;
    codeUpdate = null;
    try {
      const update = await pending.check();
      if (!update || snapshot.epoch !== epoch || snapshot.launched || updateNotices.has(update.url)) return false;
      updateNotices.add(update.url); return true;
    } catch {return false;}
  }
  /** The native title presentation ACK completes room loading. */
  async function prepareRoomPreview(epoch: number): Promise<boolean> {
    const token = sessions.current();
    if (!token || token.id !== epoch || snapshot.phase !== 'prepared' || snapshot.launched || preparedPlan?.runtimeVariant !== 'multiplayer') throw new RuntimeSessionSupersededError();
    if (snapshot.roomPreview) return true;
    const response = await send('prepare-room', {}, options.timeouts?.configure ?? 120_000);
    assertCurrent(token);
    if (response.presented !== true) throw new Error('Native room preview did not present its title');
    update({roomPreview: true});
    return true;
  }
  async function configurePreparedRoom(epoch: number, roomOptions: RuntimeConfigureOptions,
    {checkGame = false}: {checkGame?: boolean} = {}): Promise<void> {
    const token = sessions.current(), plan = preparedPlan;
    if (!token || token.id !== epoch || !plan || plan.fileOnly || plan.runtimeVariant !== 'multiplayer' ||
        snapshot.phase !== 'prepared' || snapshot.launched || launchRequested || closing || fileSession || fileClosing ||
        (!checkGame && (roomOptions.netplayMode !== 'lan' || !roomOptions.netplayUrl))) throw new RuntimeSessionSupersededError();
    const previewProgram = th128PreviewPrograms.get(token);
    if (previewProgram && !checkGame) requireTh128PreviewRoomGeneration(roomOptions.netplayUrl, previewProgram, plan.runtimeHost);
    if (!checkGame && !previewProgram) {
      const requested = new URL(String(roomOptions.netplayUrl)).searchParams.getAll('runtimeGeneration');
      if ((requested.length || plan.multiplayerProgram?.agreed) &&
          (requested.length !== 1 || !snapshot.codeGeneration || requested[0] !== snapshot.codeGeneration))
        throw new Error(options.translate('multiplayer.runtimeVersionMismatch'));
    }
    roomMenuConfigure ??= structuredClone(plan.configure);
    const product = PRODUCT_GAMES[plan.game];
    const configure = checkGame ? {...roomMenuConfigure, options: {...roomMenuConfigure.options,
      ...('multiplayer' in product && 'preflightWithoutRoom' in product.multiplayer ? {multiplayerPreflight:true} : {})}}
      : {...plan.configure, options: {...plan.configure.options, ...roomOptions}};
    update({phase: 'configuring', spectator: roomOptions.netplaySpectator === true});
    try {
      await send('configure', snapshot.roomPreview
        ? {music: configure.music, language: configure.language, options: configure.options, resources: [], runtimeResources: [], sharedResources: []}
        : {...configure, resources: configure.resources ?? [], runtimeResources: configure.runtimeResources ?? [], sharedResources: []}, options.timeouts?.configure ?? 120_000);
      assertCurrent(token);
      preparedPlan = {...plan, configure};
      if (launcherControlContext) launcherControlContext = Object.freeze({...launcherControlContext,
        options: Object.freeze(structuredClone(configure.options))});
      update({phase: 'prepared'});
    } catch (error) {assertCurrent(token); reset('error', errorText(error)); throw error;}
  }
  function completeRoomReturn(token: RuntimeSessionToken): Promise<void> {
    if (roomReturnPending?.epoch === token.id && roomReturnPending.serial === roomLaunchSerial) return roomReturnPending.promise;
    if (!launchRequested && snapshot.roomPreview) return Promise.resolve();
    const returned = roomReturnContext;
    const promise = restoreRoomMenu(token).then(() => {
      assertCurrent(token);
      if (!returned || roomReturnContext !== returned || returned.launchSerial !== roomLaunchSerial) return;
      roomReturnContext = presentedRoomMenu = null;
      for (const listener of roomReturnListeners) listener(returned);
    }), pending = {epoch: token.id, serial: roomLaunchSerial, promise};
    roomReturnPending = pending;
    void promise.then(() => {if (roomReturnPending === pending) roomReturnPending = null;},
      () => {if (roomReturnPending === pending) roomReturnPending = null;});
    return promise;
  }
  function cancelFirstFrameWait(token: RuntimeSessionToken) {
    for (const waiter of [...waiters]) if (waiter.kind === 'first-frame' && waiter.token.id === token.id) {
      waiters.delete(waiter); timers.clearTimeout(waiter.timer); waiter.reject(new RuntimeSessionSupersededError());
    }
  }
  async function restoreRoomMenu(token: RuntimeSessionToken): Promise<void> {
    assertCurrent(token);
    const plan = preparedPlan;
    if (plan?.runtimeVariant !== 'multiplayer') throw new RuntimeSessionSupersededError();
    clearFirstFrameWatchdog(); launchRequested = false;
    cancelFirstFrameWait(token);
    const configure = roomMenuConfigure ?? {...plan.configure, options: Object.fromEntries(
      Object.entries(plan.configure.options ?? {}).filter(([name]) => !name.startsWith('netplay') && name !== 'multiplayerPreflight'))};
    update({phase:'configuring',launched:false,nativeTouch:false,spectator:false,roomPreview:true,roomInputPending:false,firstFrame:false,th128RoomPath:undefined});
    try {
      await send('configure', {music: configure.music, language: configure.language, options: configure.options,
        resources: [], runtimeResources: [], sharedResources: []}, options.timeouts?.configure ?? 120_000);
    } catch (error) {if (sessions.isCurrent(token)) reset('error', errorText(error)); throw error;}
    assertCurrent(token);
    preparedPlan = {...plan, configure};
    if (launcherControlContext) launcherControlContext = Object.freeze({...launcherControlContext,
      options: Object.freeze(structuredClone(configure.options ?? {}))});
    update({phase:'prepared',launched:false,spectator:false,roomPreview:true,firstFrame:false,firstFrameTimedOut:false,
      runtimeInfo:{},netplayTiming:null,error:null});
  }
  async function returnToRoom({leaveRun = false}: {leaveRun?: boolean} = {}): Promise<void> {
    const token = sessions.current(), plan = preparedPlan;
    if (token && roomExitPending?.epoch === token.id && roomExitPending.serial === roomLaunchSerial)
      return roomExitPending.promise;
    if (!token || !plan || plan.fileOnly || plan.runtimeVariant !== 'multiplayer' || !snapshot.ready ||
        !snapshot.launched || !snapshot.roomReturnSupported || closing || fileSession || fileClosing)
      throw new Error(options.translate('runtime.roomReturnUnavailable'));
    // Player controls and navigation can request the same exit concurrently.
    // The first request owns the save, departure intent and menu transition.
    const pending = {epoch: token.id, serial: roomLaunchSerial, promise: exitRoomRun(token, leaveRun)};
    roomExitPending = pending;
    try {await pending.promise;}
    finally {if (roomExitPending === pending) roomExitPending = null;}
  }
  async function exitRoomRun(token: RuntimeSessionToken, leaveRun: boolean): Promise<void> {
    // An engine can return on its own and launch again during either await.
    // The document epoch alone cannot distinguish these launches.
    const serial = roomLaunchSerial, run = roomReturnContext;
    const assertLaunch = () => {
      assertCurrent(token);
      if (serial !== roomLaunchSerial) throw new RuntimeSessionSupersededError();
    };
    if (run && presentedRoomMenu === run) return completeRoomReturn(token);
    await sync();
    assertLaunch();
    if (!launchRequested) return completeRoomReturn(token);
    const departure = leaveRun && run && !run.spectator && Number.isInteger(run.player) && run.player >= 0;
    const response = await send('return-room', departure ? {leaveRun:true, launchSerial:serial} : {},
      options.timeouts?.configure ?? 120_000);
    assertLaunch();
    if (response.presented !== true) throw new Error('Native room menu did not present');
    await completeRoomReturn(token);
  }
  async function launch({awaitFirstFrame = false, waitForRoomPath, waitOnInputLoss}: {
    awaitFirstFrame?: boolean;
    waitOnInputLoss?: boolean;
    waitForRoomPath?(current: () => boolean): Promise<void>;
  } = {}): Promise<RuntimeSnapshot> {
    if (frame.isConnected === false) { disposeDetachedFrame(); throw new RuntimeSessionSupersededError(); }
    const token = sessions.current();
    const plan = preparedPlan;
    if (!token || !plan || plan.fileOnly || snapshot.phase !== 'prepared' || closing || fileClosing || fileSession) throw new Error('Prepare the Runtime before launch');
    const product = PRODUCT_GAMES[plan.game];
    const directory = 'runtimeFileLayout' in product && product.runtimeFileLayout === 'directory' && !plan.directPreloadHost;
    const networked = plan.configure.options?.netplayMode === 'lan';
    // TH12 multiplayer acknowledges an empty replay viewer before it has a
    // replay to present. Inspect must be able to run before playback opens.
    const waitingForReplay = plan.game === 'th12' && plan.runtimeVariant === 'multiplayer' &&
      plan.configure.options?.replayViewer === true && !plan.configure.options?.replayPath;
    launchRequested = true;
    const roomOptions = plan.configure.options;
    // A PC-98 run owns a launch serial even though its preview cannot
    // be reused. A serial does not grant support for the return-room command.
    const tagged = snapshot.roomReturnSupported ||
      waitOnInputLoss && snapshot.roomPreviewSupported && networked && !!roomOptions?.netplayUrl;
    if (tagged) roomLaunchSerial++;
    const serial = roomLaunchSerial;
    if (networked && isCompetition(plan.game)) bindReplayOwner(token, roomOptions?.netplayUrl);
    presentedRoomMenu = null;
    roomReturnContext = tagged && networked && roomOptions?.netplayUrl
      ? Object.freeze({epoch: token.id, launchSerial: serial, netplayUrl: roomOptions.netplayUrl,
        player: Number(roomOptions.netplayPlayer), spectator: roomOptions.netplaySpectator === true}) : null;
    const display = runtimeIdentity(token).runtime;
    const current = () => {
      try {return launchRequested && serial === roomLaunchSerial &&
        runtimeIdentity(token).runtime === display;} catch {return false;}
    };
    const nativeTouch = launcherControlContext && options.configureDisplay?.(display, launcherControlContext, current);
    if (nativeTouch && display.Module) display.Module.onTouchPanel = open => {
      if (current()) update({touchPanelOpen: open});
    };
    update({ phase: 'launching', nativeTouch: !!nativeTouch, touchPanelOpen: false, roomInputPending: !!waitForRoomPath });
    const resourceWait=isTh075Resources(plan.generation)?600_000:undefined;
    const presented = (awaitFirstFrame || waitForRoomPath) && !waitingForReplay ? waitFor('first-frame', token, options.timeouts?.firstFrame ?? resourceWait ?? (directory || networked ? 122_000 : 14_000)) : null;
    if (presented) void presented.catch(() => {});
    // Main app.mts4241–4289: networked launch has no local watchdog; ordinary
    // launch does not require a first-frame event to acknowledge running.
    if (networked || waitingForReplay) clearFirstFrameWatchdog();
    else armFirstFrameWatchdog(token, resourceWait ?? (directory ? 122_000 : 12_000));
    try {
      assertSoloWriter();
      await send('launch', tagged ? {
        launchSerial:roomLaunchSerial,
        ...(waitOnInputLoss && roomReturnContext && !roomReturnContext.spectator ? {netplayWaitOnInputLoss:true} : {}),
      } : {}, options.timeouts?.launch ?? resourceWait ?? (directory ? 120_000 : 15_000));
      assertCurrent(token); assertSoloWriter();
      if (tagged && (serial !== roomLaunchSerial || !launchRequested)) throw new RuntimeSessionSupersededError();
      if (directory && !networked && !waitingForReplay && !snapshot.firstFrame) armFirstFrameWatchdog(token, 12_000);
      update({ launched: true, roomPreview: false, phase: 'running' });
      const pendingUpdate = codeUpdate;
      if (!snapshot.multiplayerPreflight && pendingUpdate?.epoch === token.id) {
        codeUpdate = null;
        void pendingUpdate.check().then(ready => {
          if (!ready || disposed || snapshot.epoch !== token.id || !snapshot.launched ||
              snapshot.game !== plan.game || updateNotices.has(ready.url)) return;
          updateNotices.add(ready.url);options.onUpdateReady?.(plan.game, token.id);
        }).catch(() => {});
      }
      if (presented && waitForRoomPath) {
        // Poll the path as soon as the launch is acknowledged. A failed
        // connection must be reported even if the game never presents.
        let checking = true;
        try {
          await Promise.all([presented, waitForRoomPath(() => checking && current() && snapshot.launched)]);
        } finally {
          checking = false;
          if (current()) cancelFirstFrameWait(token);
        }
        assertCurrent(token);
        if (!current() || !snapshot.launched || !snapshot.firstFrame) throw new RuntimeSessionSupersededError();
        if (snapshot.error) throw new Error(snapshot.error);
        update({roomInputPending: false});
      } else if (presented) {await presented; assertCurrent(token);}
      return snapshot;
    } catch (error) {
      assertCurrent(token);
      if (error instanceof RuntimeSessionSupersededError && snapshot.roomReturnSupported &&
          (serial !== roomLaunchSerial || !launchRequested && snapshot.roomPreview)) throw error;
      // Main keeps an acknowledged launch alive if an optional presentation wait
      // fails; only an unacknowledged launch is reset by this event chain.
      if (!snapshot.launched) reset('error', errorText(error));
      throw error;
    }
  }
  /** Exercise the exact multiplayer engine without attaching gameplay transport.
   * Only this private operation may retire its own launched dry run without sync.
   * An aborted dependency may settle later, but prepareOwned's operation/epoch
   * fences prevent it from acquiring or replacing the next Runtime. */
  async function checkMultiplayer(input: RuntimePlan, signal: AbortSignal, onPrepared?: (prepared: RuntimeSnapshot) => void,
    onReady?: RuntimeReadyContinuation): Promise<void> {
    if (signal.aborted) throw new RuntimeSessionSupersededError();
    if (preflight || sessions.current() || closing || fileClosing || fileSession || snapshot.saveError || snapshot.closeError || snapshot.ready || snapshot.launched) {
      throw new Error('Close the current Runtime before checking a game');
    }
    const product = PRODUCT_GAMES[input.game], multiplayer = product && 'multiplayer' in product ? product.multiplayer : null;
    if (input.runtimeVariant !== 'multiplayer' || !multiplayer || input.configure.options?.replayViewer || input.configure.options?.replayPath !== undefined ||
        Object.entries(input.configure.options ?? {}).some(([key, value]) => key.startsWith('netplay') && value !== undefined)) {
      throw new Error('A game check requires a multiplayer plan without gameplay transport or replay');
    }
    const plan = structuredClone(input), owner: PreflightOwner = {epoch: null};
    plan.configure.options = {...plan.configure.options};
    delete plan.configure.options.multiplayerPreflight;
    if ('preflightWithoutRoom' in multiplayer) plan.configure.options.multiplayerPreflight = true;
    preflight = owner;
    let rejectAbort!: (error: Error) => void;
    const aborted = new Promise<never>((_resolve, reject) => {rejectAbort = reject;});
    const abort = () => rejectAbort(new RuntimeSessionSupersededError());
    owner.interrupt = abort;
    signal.addEventListener('abort', abort, {once: true});
    const failures: unknown[] = [];
    try {
      const prepared = await Promise.race([prepareOwned(plan, undefined, owner, onReady ? async epoch => {
        const final = structuredClone(await onReady(epoch));
        if (final.configure.options?.replayViewer || final.configure.options?.replayPath !== undefined || Object.entries(final.configure.options ?? {}).some(([key, value]) => key.startsWith('netplay') && value !== undefined)) {
          throw new Error('A game check requires a multiplayer plan without gameplay transport or replay');
        }
        final.configure.options = {...final.configure.options};
        delete final.configure.options.multiplayerPreflight;
        if ('preflightWithoutRoom' in multiplayer) final.configure.options.multiplayerPreflight = true;
        return final;
      } : undefined), aborted]);
      if (signal.aborted || prepared.epoch !== owner.epoch || snapshot.epoch !== owner.epoch) throw new RuntimeSessionSupersededError();
      onPrepared?.(prepared);
      const launched = await Promise.race([launch({awaitFirstFrame: true}), aborted]);
      if (signal.aborted || launched.epoch !== owner.epoch || snapshot.epoch !== owner.epoch || launched.phase !== 'running' || !launched.firstFrame) {
        throw new RuntimeWaitTimeoutError('first-frame', options.translate('runtime.firstFrameLate'));
      }
    } catch (error) {
      failures.push(error);
    }
    signal.removeEventListener('abort', abort);
    try {
      // Never close a successor or an unrelated retained native title. The
      // private marker also survives a terminal native loss for cleanup.
      if (owner.epoch !== null && (snapshot.epoch === owner.epoch || terminalLossEpoch === owner.epoch)) {
        if (!await close()) failures.push(new Error(snapshot.closeError ?? 'Could not close the multiplayer game check'));
      }
    } catch (error) {
      failures.push(error);
    } finally {
      if (preflight === owner) preflight = null;
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, failures.map(error => errorText(error)).join(' | '), {cause: failures[0]});
    if (signal.aborted) throw new RuntimeSessionSupersededError();
  }
  async function sync() {
    if (preflightEpoch !== null) throw new Error('Game checks do not save Runtime data');
    if (fileSession) throw new Error('Wait for the Runtime file operation before saving');
    const token = sessions.current();
    if (!token || !snapshot.ready) throw new Error(options.translate('runtime.notReady'));
    await send('sync', {}, 10_000); assertCurrent(token); update({ saveError: null });
  }
  async function cancelTitleNetwork() {
    const token = sessions.current();
    if (!token || !snapshot.ready || !snapshot.launched) throw new Error(options.translate('runtime.notReady'));
    await send('network-cancel', {}); assertCurrent(token);
  }
  function request<C extends RuntimeRequestCommand>(command: C, payload: RuntimeCommandPayloads[C], timeout?: number) {
    if (!['playback', 'spectator-playback', 'list', 'read', 'write', 'remove', 'resources', 'retry-music', 'display-options'].includes(command)) {
      return Promise.reject(new Error('Lifecycle commands must use prepare, launch or sync'));
    }
    if (preflightEpoch !== null) return Promise.reject(new Error('Game-check files are owned by its Runtime preparation'));
    if (snapshot.temporarySave && (command === 'write' || command === 'remove'))
      return Promise.reject(new RuntimeSaveBusyError(options.translate('room.saveInUse')));
    if (fileSession || fileClosing) return Promise.reject(new Error('Runtime file access is already in progress'));
    if (command === 'spectator-playback' && (!snapshot.launched || !snapshot.spectator || snapshot.game === 'th09'))
      return Promise.reject(new Error('Spectator playback is unavailable for this Runtime'));
    if (command === 'display-options' && snapshot.game !== 'th03') return Promise.reject(new Error('Display options are unavailable for this Runtime'));
    return send(command, payload, timeout);
  }
  /** Acquire synchronously so a same-tick Start cannot race file decoding or writes.
   * A terminal Runtime event invalidates callbacks even while local file I/O waits. */
  function withFileSession<T>(game: GameId, operation: (access: RuntimeFileSession) => Promise<T>,
    {readOnly = false, replayMutation = false, runtimeVariant, epoch}: {readOnly?: boolean; replayMutation?: boolean; runtimeVariant?: 'normal' | 'multiplayer'; epoch?: number} = {}): Promise<T> {
    const token = sessions.current();
    if (snapshot.temporarySave && !readOnly) return Promise.reject(new RuntimeSaveBusyError(options.translate('room.saveInUse')));
    const readableRunning = (readOnly || replayMutation) && snapshot.phase === 'running' && snapshot.launched;
    if (!token || preflightEpoch !== null || disposed || closing || fileClosing || fileSession ||
        (!readableRunning && (launchRequested || snapshot.launched || snapshot.phase !== 'prepared')) ||
        snapshot.game !== game || !snapshot.ready || snapshot.saveUnavailable ||
        (runtimeVariant !== undefined && snapshot.runtimeVariant !== runtimeVariant) || (epoch !== undefined && token.id !== epoch)) {
      return Promise.reject(new Error('Prepare this game and stop playback before managing its files'));
    }
    let invalidate!: () => void;
    const invalidated = new Promise<never>((_resolve, reject) => {
      invalidate = () => reject(new RuntimeSessionSupersededError());
    });
    const session: FileSessionOwner = {token, invalidated: false, restarting: false,
      invalidate() {session.invalidated = true; invalidate();}, promise: Promise.resolve()};
    const assertOwner = () => {
      if (disposed || session.invalidated || fileSession !== session) throw new RuntimeSessionSupersededError();
    };
    function fileAccess(currentToken: RuntimeSessionToken): RuntimeFileSession {
      const assertAccess = () => {
        assertOwner(); assertCurrent(currentToken);
        const allowed = snapshot.phase === 'prepared' && !launchRequested && !snapshot.launched || (readOnly || replayMutation) && snapshot.phase === 'running' && snapshot.launched;
        if (session.token !== currentToken || session.restarting || !allowed) throw new RuntimeSessionSupersededError();
      };
      return Object.freeze({
        epoch: currentToken.id,
        async send<C extends RuntimeFileCommand>(command: C, payload: RuntimeCommandPayloads[C]) {
          assertAccess();
          if (!['list', 'read', 'write', 'remove'].includes(command)) throw new Error('Invalid Runtime file command');
          if (readOnly && !['list', 'read'].includes(command)) throw new Error('Read-only Runtime file sessions cannot mutate files');
          if (replayMutation && ['write', 'remove'].includes(command)) {
            const path = (payload as {path?: unknown}).path;
            if (!isReplayFilePath(path) || isHsobReplayPath(path) !== (game === 'hsob')) throw new Error('A Replay mutation cannot change save, config or Hint files');
          }
          const response = await send(command, payload); assertAccess(); return response;
        },
        async sync() {
          assertAccess(); await send('sync', {}, 10_000); assertAccess(); update({saveError: null});
        },
        async playback(payload: RuntimeCommandPayloads['playback']) {
          assertAccess();
          if (!replayMutation || readOnly || !snapshot.launched) throw new Error('Playback handoff requires an active Replay mutation');
          const response = await send('playback', payload); assertAccess(); return response;
        },
        async retire() {
          assertAccess();if (readOnly) throw new Error('Read-only Runtime file sessions cannot retire the game');
          if (!reset('idle', null, null, null, session)) throw new Error(snapshot.closeError ?? 'Could not retire the imported-file Runtime');
        },
        async restart({sync: flush = true} = {}) {
          assertAccess();
          if (readOnly) throw new Error('Read-only Runtime file sessions cannot restart the game');
          const plan = preparedPlan;
          if (!plan || plan.game !== game) throw new RuntimeSessionSupersededError();
          session.restarting = true;
          // A separate Package lease bridges retirement's release and the new
          // owner's retain, including asynchronous code/resource preparation.
          const pin = `runtime-restart-${game}-${currentToken.id}-${Math.random().toString(36).slice(2)}`;
          let pinAcquired = false, pinActive = false, pinTimer: Timer | null = null;
          try {
            if (flush) await send('sync', {}, 10_000); assertOwner(); assertCurrent(currentToken);
            const pinnedGeneration = plan.generation;
            if (pinnedGeneration) {
            await deps.retainGeneration(game, pinnedGeneration.id, {leaseId: pin}); pinAcquired = true;
            assertOwner(); assertCurrent(currentToken);
            pinActive = true;
            pinTimer = timers.setInterval(() => {
              if (!pinActive) return;
              void deps.retainGeneration(game, pinnedGeneration.id, {leaseId: pin}).then(() => {
                if (!pinActive) return deps.releaseGeneration(pin);
              }).catch(warn);
            }, options.timeouts?.lease ?? 300_000);
            }
            if (!reset('idle', null, null, null, session)) throw new Error(snapshot.closeError ?? 'Could not retire Runtime for save verification');
            assertOwner();
            await prepareOwned(plan, session); assertOwner();
            const next = sessions.current();
            if (!next || next.id === currentToken.id || next.game !== game) throw new RuntimeSessionSupersededError();
            assertCurrent(next); session.token = next;
            session.restarting = false;
            options.onFileSessionRestart?.(currentToken.id, next.id);
            return fileAccess(next);
          } finally {
            pinActive = false;
            if (pinTimer !== null) timers.clearInterval(pinTimer);
            if (pinAcquired) await deps.releaseGeneration(pin).catch(warn);
            session.restarting = false;
          }
        },
      });
    }
    const access = fileAccess(token);
    fileSession = session;
    session.promise = Promise.race([Promise.resolve().then(() => {assertOwner(); assertCurrent(token); return operation(access);}), invalidated]).finally(() => {
      if (fileSession === session) {fileSession = null; update({fileOperationBusy: false});}
    });
    update({fileOperationBusy: true});
    return session.promise as Promise<T>;
  }
  async function runCloseStep(step: (signal: AbortSignal) => Promise<boolean>) {
    closeStep = new AbortController();
    try {return await step(closeStep.signal);}
    finally {closeStep = null;}
  }
  type TitleSaveStep = 'prepare' | 'verify' | 'handoff';
  async function checkTitleSave(step: TitleSaveStep, signal: AbortSignal) {
    const token = sessions.current();
    if (token?.game !== 'th09' || token.runtimeVariant !== 'normal' ||
        !snapshot.launched || !snapshot.ready || closing || signal.aborted) throw new RuntimeSessionSupersededError();
    const checked = await saveBeforeExit(token, async () => {
      if (step === 'handoff') await sync();
      return !signal.aborted;
    }, signal, step);
    if (!checked || signal.aborted || closing || !snapshot.ready || !snapshot.launched) throw new RuntimeSessionSupersededError();
    assertCurrent(token); assertSoloWriter();
  }
  async function saveBeforeExit(token: RuntimeSessionToken, save: () => Promise<boolean>, signal: AbortSignal, title?: TitleSaveStep) {
    const writer = saveWriter, tabs = writer?.olderTabs, game = snapshot.game;
    if (!snapshot.launched || snapshot.fileOnly || !game || !writer || !tabs || !options.confirmLegacyExit)
      return save();

    // Older pages can read files first and acquire the product lock only
    // after this page releases it. Keep both locks through consent and sync.
    // Preparing the room leaves the title open. Only a committed handoff
    // syncs it, after the player has already reviewed any older tabs.
    let saved = false;
    for (;;) {
      let ids: string[] | null;
      try {ids = await saveQuery(tabs.conflicts(), signal);}
      catch (error) {
        if (signal.aborted) return false;
        if (writer.assert()) warn(error);
        ids = null;
      }
      if (!sessions.isCurrent(token) || !snapshot.ready) return false;
      if (!writer.assert()) return saved || save();
      if (ids?.length === 0) {
        if (saved || title === 'prepare' || title === 'verify') return true;
      } else {
        // Never hold the other players at the synchronized start for a dialog.
        if (title === 'verify' || title === 'handoff')
          throw new RuntimeSaveBusyError(options.translate('cloudSave.legacyRoomBlocked'));
        const linked = linkAbortSignals(writer.signal, signal);
        try {
          if (!await options.confirmLegacyExit(game, linked.signal, title === 'prepare') || !sessions.isCurrent(token) || !snapshot.ready) return false;
        } finally {linked.dispose();}
        // An unavailable lease store cannot prevent an explicit save and exit.
        if (!ids) return save();
        tabs.confirm(ids);
      }
      if (!await save()) return false;
      // A legacy mount that overlapped the flush needs its own consent and
      // one more sync after the other page has been closed.
      saved = true;
    }
  }
  async function confirmFinishedGame(token: RuntimeSessionToken, signal: AbortSignal) {
    const writer = saveWriter, tabs = writer?.olderTabs, game = snapshot.game;
    if (!writer || !tabs || !game || !options.confirmLegacyQuit) return true;
    // No further sync is possible. A failed read still warrants a warning.
    for (;;) {
      let ids: string[] | null;
      try {ids = writer.assert() ? await saveQuery(tabs.conflicts(), signal) : null;}
      catch (error) {if (writer.assert()) warn(error); ids = null;}
      if (signal.aborted || !sessions.isCurrent(token)) return false;
      if (ids?.length === 0) return true;
      // Losing the coordination connection is not consent to drop the
      // product lock. Only retiring the session can cancel this prompt.
      const confirmed = await options.confirmLegacyQuit(game, signal);
      if (!confirmed || signal.aborted || !sessions.isCurrent(token)) return false;
      if (!ids || !writer.assert()) return true;
      tabs.confirm(ids);
    }
  }
  function close({ discardUnsaved = false, decide, beforeReset }: {
    discardUnsaved?: boolean;
    decide?: (error: unknown, signal: AbortSignal) => Promise<RuntimeCloseDecision>;
    /** After save consent, retire native presentation before navigating the iframe. */
    beforeReset?: () => Promise<void>;
  } = {}): Promise<boolean> {
    if (frame.isConnected === false) { disposeDetachedFrame(); return Promise.resolve(false); }
    preflight?.interrupt?.();
    if (closing) return closing;
    if (fileClosing) return fileClosing;
    if (fileSession) {
      const continueClose = () => {fileClosing = null; return close({discardUnsaved, decide, beforeReset});};
      const waiting = fileSession.promise.then(continueClose, continueClose);
      fileClosing = waiting; return waiting;
    }
    if (disposed) return Promise.resolve(!detachedFrameLost && terminalLossEpoch === null);
    const token = sessions.current();
    const dryRun = preflightEpoch !== null && (token?.id === preflightEpoch || terminalLossEpoch === preflightEpoch);
    if (terminalLossEpoch !== null && !discardUnsaved && !dryRun) return Promise.resolve(false);
    const previousPhase = snapshot.phase;
    const task = (async () => {
      if (!discardUnsaved && !dryRun && token && snapshot.ready) {
        update({ phase: 'saving', saveError: null, closeError: null });
        const leave = await runCloseStep(signal => saveBeforeExit(token, () => confirmRuntimeClose({
          runtimeReady: () => sessions.isCurrent(token) && snapshot.ready,
          sync,
          decide: async error => {
            if (sessions.isCurrent(token)) update({ saveError: errorText(error) });
            return decide ? decide(error, signal) : 'stay';
          },
        }), signal));
        if (terminalLossEpoch === token.id) return false;
        if (!sessions.isCurrent(token)) return !detachedFrameLost;
        // An explicit Stay resolves the pending close decision, including a
        // preparation waiting behind it. A default/no-UI failure stays visible.
        if (!leave && !snapshot.exit) { update({ phase: previousPhase, ...(decide ? {saveError: null} : {}) }); return false; }
      }
      if (!token || sessions.isCurrent(token)) {
        if (beforeReset) await beforeReset();
        if (token && !sessions.isCurrent(token)) return !detachedFrameLost && terminalLossEpoch === null;
        if (token && snapshot.phase === 'exited') {
          const confirmed = await runCloseStep(signal => confirmFinishedGame(token, signal));
          if (!confirmed || !sessions.isCurrent(token)) return false;
        }
        // A preview-only room reports its return after the document has
        // actually retired. Cancelling a failed save must keep the seat live.
        const retired = !snapshot.roomReturnSupported && snapshot.launched && roomReturnContext;
        const cleared = reset();
        if (cleared && (retiringWriter || beforeReset || options.onFrameRetired)) await waitForBlankFrame();
        if (cleared && retired) for (const listener of roomReturnListeners) listener(retired);
        if (cleared) options.onFrameRetired?.();
        return cleared;
      }
      return false;
    })().catch(error => {
      // A dismissed/rejected UI decision is not consent to leave and must not
      // strand the service in its transient saving state.
      if (token && sessions.isCurrent(token)) update({ phase: snapshot.exit ? snapshot.phase : previousPhase, saveError: errorText(error) });
      throw error;
    }).finally(() => { if (closing === task) closing = null; });
    closing = task; return task;
  }
  function isBlankFrame() {
    try {
      const runtime = frame.contentWindow, document = runtime?.document as {URL?: string; readyState?: string} | undefined;
      return runtime?.location.href === 'about:blank' && !!document &&
        (document.URL === undefined || document.URL === 'about:blank') && document.readyState !== 'loading';
    } catch {return false;}
  }
  function observeBlankFrame(onCommit?: () => void) {
    let finished = false;
    let resolve!: () => void;
    const committed = new Promise<void>(done => {resolve = done;});
    const changed: EventListener = () => {if (isBlankFrame()) finish();};
    function finish() {
      if (finished) return;
      finished = true;
      frame.removeEventListener('load', changed);
      onCommit?.();
      resolve();
    }
    frame.addEventListener('load', changed);
    return {committed, finish, timedOut: false};
  }
  function waitForBlankFrame(): Promise<void> {
    if (isBlankFrame()) {
      retiringWriter?.finish();
      return Promise.resolve();
    }
    // Popping the host history before the child commits can cancel retirement
    // and preserve the old game document in the next launch's parent entry.
    const pending = retiringWriter ?? observeBlankFrame();
    if (pending.timedOut) {
      replaceFrameLocation('about:blank', null);
      pending.timedOut = false;
      if (isBlankFrame()) pending.finish();
    }
    return new Promise<void>((resolve, reject) => {
      const timeout = timers.setTimeout(() => {
        // Bound this caller, not the ownership of a still-live game.
        if (pending === retiringWriter) pending.timedOut = true;
        else pending.finish();
        reject(new Error('Runtime iframe retirement did not complete'));
      }, options.timeouts?.ready ?? 120000);
      void pending.committed.then(() => {timers.clearTimeout(timeout); resolve();});
    });
  }
  function cancel() {
    if (frame.isConnected === false) { disposeDetachedFrame(); return; }
    if (launchRequested || snapshot.launched || closing || fileClosing || fileSession || terminalLossEpoch !== null) throw new Error('Save and close the current Runtime first');
    preflight?.interrupt?.();
    if (!reset()) throw new Error(snapshot.closeError ?? snapshot.saveError ?? snapshot.error ?? 'Runtime cancellation failed');
  }
  function postInput<C extends RuntimeInputCommand>(command: C,
    payload: RuntimeCommandPayloads[C] & (C extends 'keyboard' ? Partial<HostedKeySpec> : unknown)): boolean {
    const context = getInputContext();
    if (!context.ready || !context.launched || context.spectator ||
        RUNTIME_PROTOCOL_COMMAND_BEHAVIOR[command].response !== 'optional') return false;
    return deliverRuntimeInput(context, { ...payload, protocol: HOST_PROTOCOL, game: context.game, epoch: context.epoch, command });
  }
  function spectatorRoomState(runId: number, waiting: boolean): boolean {
    const context = getInputContext();
    // The spectator room protocol must continue while player controls are gated.
    if (!context.ready || !snapshot.launched || !context.spectator || context.game !== 'th09') return false;
    return deliverRuntimeInput(context, {protocol: HOST_PROTOCOL, game: context.game,
      epoch: context.epoch, command: 'spectator-room-state', runId, waiting});
  }
  function dispose() {
    if (disposed) return;
    if (frame.isConnected === false) { disposeDetachedFrame(); return; }
    if (terminalLossEpoch !== null) {
      if (sessions.current()) throw new Error('Acknowledge the lost Runtime and close its frame before disposal');
      finishDisposal(); return;
    }
    if (snapshot.ready || launchRequested || closing || fileSession || fileClosing) throw new Error('Close the Runtime before disposing its service');
    if (!reset()) throw new Error(snapshot.closeError ?? snapshot.saveError ?? snapshot.error ?? 'Runtime disposal failed');
    finishDisposal();
  }
  function finishDisposal() {
    disposed = true;
    audioMix.detach();
    host.removeEventListener('message', onMessage); frame.removeEventListener('load', onLoad);
    if (host.__eaglerSoloSaveSignalV1 === soloSaveSignal) delete host.__eaglerSoloSaveSignalV1;
    if (host.__eaglerRoomSaveSignalV1 === roomSaveSignal) delete host.__eaglerRoomSaveSignalV1;
    if (host.__eaglerPrepareManagedRuntimeDataV1 === provideData) delete host.__eaglerPrepareManagedRuntimeDataV1;
    if(host.__eaglerCaptureReplayV1===captureReplay)delete host.__eaglerCaptureReplayV1;
    for(const queue of replayUploads.values())queue.close();
    if (host.__eaglerReadRuntimeMusicV1 === provideMusic) delete host.__eaglerReadRuntimeMusicV1;
    if (host.__eaglerUploadTh09ReplayV1 === uploadTh09Replay) delete host.__eaglerUploadTh09ReplayV1;
    listeners.clear();
    eventListeners.clear();
    roomReturnListeners.clear();
  }
  /**
   * Last-resort cleanup AFTER a DOM owner has already removed this iframe.
   * This cannot save, confirm leaving, or force-discard a connected/unknown
   * frame. Normal navigation must await close() while the frame still exists.
   */
  function disposeDetachedFrame() {
    if (disposed) return;
    if (frame.isConnected !== false) throw new Error('Detached Runtime cleanup requires an already removed iframe');
    const hadSession = sessions.current() !== null;
    const mayHaveUnsavedProgress = snapshot.ready || launchRequested;
    const failure = new Error(mayHaveUnsavedProgress
      ? 'Runtime iframe was removed before save/close; unsaved progress may be lost'
      : 'Runtime iframe was removed while its session was active');
    detachedFrameLost = hadSession;
    retireSaveWriter();
    invalidateFileSession();
    operation++; finishProgramTransfers(); sessions.clear(); generations.clear(); releaseLease();
    rejectPending(failure);
    runtimeDocument = null; preparedPlan = null; launchRequested = false;
    preflightEpoch = null;
    // Do not post input/sync or navigate a frame which its DOM owner destroyed.
    update({ phase: hadSession ? 'error' : snapshot.phase, ready: false, launched: false,
      epoch: null, source: null, firstFrame: false, th128RoomPath: undefined, progress: null, temporarySave: false, legacySaveRisk: false,
      saveUnavailable: hadSession || snapshot.saveUnavailable,
      error: snapshot.error ?? (hadSession ? failure.message : null),
      saveError: mayHaveUnsavedProgress ? failure.message : snapshot.saveError });
    finishDisposal();
    if (hadSession) warn(failure);
  }
  host.__eaglerSoloSaveSignalV1 = soloSaveSignal;
  host.__eaglerRoomSaveSignalV1 = roomSaveSignal;
  host.__eaglerPrepareManagedRuntimeDataV1 = provideData;
  host.__eaglerReadRuntimeMusicV1 = provideMusic;
  host.__eaglerUploadTh09ReplayV1 = uploadTh09Replay;
  host.__eaglerCaptureReplayV1=captureReplay;
  host.addEventListener('message', onMessage); frame.addEventListener('load', onLoad);
  return Object.freeze({ requestReplayUpload, prepare, prepareWithReady, checkPreparedCodeUpdate, prepareRoomPreview, configurePreparedRoom, returnToRoom, launch, checkMultiplayer, sync, close, cancel, dispose, disposeDetachedFrame, withFileSession, send: request, cancelTitleNetwork, checkTitleSave, postInput, spectatorRoomState, getInputContext, getMidiEventContext, getLauncherControlContext, extendOggResources, openRoomSocket,
    getRoomHud, setAudioLevels: audioMix.set,
    getSnapshot: () => snapshot, getNetworkSnapshot: () => network.snapshot(),
    getCurrentRoomRun: () => launchRequested && snapshot.launched ? roomReturnContext : null,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    subscribeEvents: (listener: (message: RuntimeEventMessage) => void) => {eventListeners.add(listener); return () => {eventListeners.delete(listener);};},
    subscribeRoomReturns: (listener: (context: RuntimeRoomReturnContext) => void) => {roomReturnListeners.add(listener); return () => {roomReturnListeners.delete(listener);};},
  });
}
type RuntimeServiceImplementation = ReturnType<typeof createRuntimeService>;
export type RuntimeService = Omit<RuntimeServiceImplementation, 'prepareWithReady'> & {
  /** Optional staged hook; synthetic fixtures and legacy callers use prepare(). */
  prepareWithReady?: RuntimeServiceImplementation['prepareWithReady'];
};
