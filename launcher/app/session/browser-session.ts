import {inputSuffix} from '../models/game-profile';
import {runtimeMatch} from '../../src/contracts/runtime-protocol.mts';
import type {LauncherWindow} from '../../src/launcher/app-types.mts';
import {COMPETITIONS} from '../../../common/contracts/competition.mjs';
import {competitionApi} from '../models/competitive-games';
import {collectLocalSaveFiles, localSaveTargets, readLocalSaveFiles, readLocalManagedFiles, saveDirectoryLanguage, th10LegacyScore, type LocalSaveReader} from '../services/local-save-storage';
import {accountsEnabled} from '../release-features';
import type {CloudSaveSync} from '../services/cloud-save-sync';
import {createRelayEntryRouting} from '../../src/launcher/relay-entry-routing.mts';
import {DEFAULT_GAME_OPTIONS} from '../../src/launcher/game-preferences.mts';
import {loadCompatibleSiteManifest} from '../../src/contracts/compat/host-manifest.mts';
import {createNetplayTelemetry} from '../../src/launcher/netplay-telemetry.mts';
import {isAbortError, linkAbortSignals, waitWithAbort} from '../services/abort-signals';
import {DEFAULT_PRODUCT_ID, DEFAULT_MULTIPLAYER_PRODUCT_ID, PRODUCT_IDS, PRODUCT_GAMES, createLocalProductManifest, productEnabledForBuild, productRequiresImport, gameIdForProduct, isMultiplayerProductId, multiplayerConfigForProduct, type ProductId, type GameId} from '../../src/contracts/product-catalog.mts';
import type {SiteManifest} from '../../src/contracts/site-manifest.mts';
import {detectUiLocale, isUiLocale, isUiMessageKey, localeHome, saveUiLocalePreference, type UiLocale} from '../../src/launcher/i18n.mts';
import {replayImportAcceptFor, supportsReplayViewer} from '../../src/launcher/replay-files.mts';
import {discouragedBrowserId} from '../../src/launcher/browser-support.mts';
import {createMultiplayerIdentityStore, multiplayerMemberId} from '../../src/launcher/multiplayer-identity.mts';
import {createMultiplayerRoomSessionStore} from '../../src/launcher/multiplayer-room-session.mts';
import {buildMultiplayerDiagnosticRelayUrl} from '../../src/launcher/multiplayer-relay-url.mts';
import {createNetworkDiagnosticsModel} from '../components/directory/network-diagnostics-model';
import {createLobbyDirectory} from '../services/lobby-directory';
import {translate, type Translate} from '../i18n';
import {createGameSettingsModel, settingsChangeResetsRuntime, type RuntimeVolumeChange, type SettingsSnapshot} from '../models/game-settings';
import {createGamepadMappingModel} from '../../src/launcher/gamepad-mapping.mts';
import {createKeyboardPreferences} from '../../src/launcher/keyboard-preferences.mts';
import {createTh09LocalInput} from '../../src/launcher/th09-local-input.mts';
import {createTouchLayoutModel, type TouchLayoutOrientation} from '../models/touch-layout';
import {createDecisionStore} from '../models/decisions';
import {classifyPlayerMode, playerUsesGameInput, type PlayerMode} from '../models/player-mode';
import {createGameUpdatePrompt, type GameUpdateContext} from '../models/game-update-prompt';
import {createTransferModel} from '../models/transfer';
import {createGameDownloads, gameDownloadProgress, type GameDownload} from '../models/game-downloads';
import {createGameInstallation, installationReady, type GameInstallPlan} from '../services/game-installation';
import {createGameInstallPreview, isLocalInstallPreview} from '../models/game-install-preview';
import {createNetworkActivityTracker} from '../../src/launcher/network-activity.mts';
import {createGameDataImportModel} from '../models/game-data-import';
import {roomCodeFromUrl, resolveRoomInvite, routedProductFromUrl} from '../../src/launcher/route-state.mts';
import {createStartupErrorModel} from '../models/startup-error';
import {createFeedbackModel} from '../models/feedback';
import {createSpectatorPlayback, spectatorPlaybackCommand, type SpectatorPlaybackAction} from '../../src/launcher/spectator-playback.mts';
import {createPlaybackWakeLock, playbackKeepsScreenAwake} from '../services/playback-wake-lock';
import {createGameplayNetwork} from '../models/gameplay-network';
import {createNetplayCalibration} from '../models/netplay-calibration';
import {createTitleNetwork} from '../models/title-network';
import {createSitePreferencesModel, bindSitePreferencesToDocument} from '../models/site-preferences';
import {createReplayModel, type ReplayModel} from '../models/replays';
import {relocateReplayPlayback} from '../services/replay-relocation';
import {createMetadataService, installedGamePlayable, requiresLocalGameData} from '../services/metadata';
import {createPackageAcquisition, type PreparationProgress} from '../services/package-acquisition';
import {prepareFilePlan, prepareGame, prepareGameCheck, prepareRoomResourcePlan, requiresSaveLanguagePack, roomReplayOptions,
  SaveLanguagePackError, type MultiplayerPreparation, type GamePreparationInput, type PreparedGame} from '../services/game-preparation';
import {musicModeLabel} from '../services/game-resources';
import {resolveMusicAvailability} from '../../src/launcher/music-availability.mts';
import {createPreparationNetwork, packageNetworkMetadata} from '../services/preparation-network';
import {createRoomPreparation} from '../services/room-preparation';
import {createRoomSession, type RoomSession} from './room-session';
import type {RoomLaunchContext, RoomOperationContext, RoomPreparationProgress} from '../services/multiplayer-room';
import {isGameDataAcquisitionFailure} from '../services/game-data-acquisition';
import {allowsTemporarySolo, coordinatesLocalSave, RuntimeSaveBusyError} from '../services/runtime-save';
import {acquireProductSaveLock, type ProductLock} from '../services/save-lock';
import {createRuntimeService, RuntimeSessionSupersededError, RuntimeWaitTimeoutError, type RuntimeRoomReturnContext, type RuntimeService, type RuntimeSnapshot} from '../services/runtime';
import {configureGameDisplay} from '../services/player-input';
import {bindPixelPerfectDisplay, setPixelPerfectDisplay} from '../services/pixel-perfect-display';
import {createExternalMidiPort} from '../services/external-midi';
import {createMidiBridge} from '../services/midi-bridge';
import {createTouchNativePorts, playbackFullscreenOrientation} from '../services/touch-native';
import {createStartupController} from '../services/startup';
import {createLocalPackageMaintenance} from '../services/local-package-maintenance';
import {createMetadataRetry} from '../services/metadata-retry';
import {createAppShellService, type AppShellOptions} from '../services/app-shell';
import {createBrowserPorts} from '../services/browser-ports';
import {createFileActions, type ImportFileKind} from '../services/files';
import {createReplayStorageReader} from '../services/replay-storage';
import {accountRequest} from '../services/account-client';
import type {ReplayEntry, WatchMatchReplay} from '../models/competition-replay-archive';
import {errorText} from '../services/error-text';
import {launcherBaseUrl, LOBBY_PATH} from '../navigation/addresses';
import {launcherHomeLocale} from '../navigation/initial-ui-locale';
import {testFeaturesEnabled} from '../../src/launcher/test-features.mts';
import type {RoomSaveNotice} from '../components/room/types';
import type {SettingsActions} from '../components/settings/types';
import type {InformationDialogId, HostSelection, SurfaceContext, Surface} from '../navigation/surface-navigation';

export interface BrowserNavigationPorts {
  /** Committed Router address. History may briefly point at a seeded Back parent. */
  routeUrl?: string;
  /** Current parent selection, restored when an in-player browser changes mode. */
  productId?: ProductId | null;
  hasSelection: boolean;
  context?: SurfaceContext;
  applyHostSelection(selection: HostSelection): void;
  syncSelectionFromRoute(): ProductId | null;
  openPlayer(product: ProductId, options?: {dismissInfo?: boolean}): void;
  openRoomFullscreen?(): void;
  closeRoomFullscreen?(): Promise<void> | void;
  openDirectory(product: ProductId): void;
  closeSurface(): void;
  completeRuntimeClose(context?: {titleOverlayWasOpen?: boolean}): void;
  openInfoDialog(id: InformationDialogId, options?: {replace?: boolean}): void;
  infoDialogOpen(id: InformationDialogId): boolean;
  closeInfoDialog(id?: InformationDialogId): void;
  closeReplayFileLayers(): void;
  selectLobbyProduct(product: ProductId): void;
  navigateToRoom(url: string): void;
  setLocaleAddress(locale: UiLocale): void;
  restoreRoomRoute(input: {product: ProductId; code: string; fromDirectory: boolean}): void;
  enterRoomRoute(input: {product: ProductId; code: string}): void;
  switchRoomProduct(input: {product: ProductId; code: string; fromDirectory: boolean; spectator: boolean}): void;
  settleRoomInvite(): void;
  leaveTitleRoomRoute(baseProduct: ProductId): void;
  leaveRoomRoute(input: {product: ProductId; fromDirectory: boolean; message?: string}): 'options' | 'directory';
  closeRoomPanel(): void;
  closeRoomSettings(): void;
}
export interface BrowserSessionSnapshot {
  locale: UiLocale;
  runtime: RuntimeSnapshot | null;
  roomSaveNotice?: RoomSaveNotice;
  playerOpen: boolean;
  roomPlayerExpanded?: boolean;
  touchHelpOpen: boolean;
  activity: number;
  metadataRevision: number;
  startupError: unknown | null;
  soloResourceCheck?: GameId | null;
  installationJob?: GameDownload | null;
  installationReason?: string;
  installationCompleted?: GameDownload | null;
  roomLaunchStage: 'runtime' | 'path' | null;
  roomReloadPending?: boolean;
  replayViewer: boolean;
  replayStarting?: boolean;
  replayOpening?: boolean;
  competitionReplay?: ReplayEntry;
  spectatorViewer?: boolean;
  th09NetworkOverlayOpen: boolean;
  bootTouchPreview: 'touch' | 'touch-hud' | null;
  bootTouchPreviewImage: string | undefined;
}
/** One document owner. Construction is browser-only and intentionally separate
 * from React render. The permanent iframe is attached once by its callback ref. */
export function createBrowserSession({document, window, entryPath, appShellDeployment}: {document: Document; window: LauncherWindow; entryPath: string; appShellDeployment?: AppShellOptions['deployment']}) {
  const baseUrl = launcherBaseUrl(window.location.href, entryPath);
  const directoryEntry = LOBBY_PATH.test(entryPath);
  const entryUrl = new URL(window.location.href);
  const testBuild = testFeaturesEnabled(window) || entryUrl.searchParams.has('test');
  let storage: Storage | null = null;
  try {storage = window.localStorage;} catch {}
  const getGamepads=typeof window.navigator.getGamepads==='function'?()=>window.navigator.getGamepads():undefined;
  const gamepad = createGamepadMappingModel({storage,getGamepads});
  const keyboardPreferences = createKeyboardPreferences(storage);
  const th19Keyboard = createKeyboardPreferences(storage,'th19');
  const th075Keyboard = createKeyboardPreferences(storage,'th075');
  const th075Gamepad = createGamepadMappingModel({storage,scope:'th075',getGamepads});
  const th19Gamepad = createGamepadMappingModel({storage,scope:'th19',getGamepads});
  const th09LocalInput = createTh09LocalInput(storage);
  const iosWebKitTouch = /iPad|iPhone|iPod/i.test(window.navigator.userAgent) || /Macintosh/i.test(window.navigator.userAgent) && window.navigator.maxTouchPoints > 1;
  const mobile = iosWebKitTouch || (window.navigator as Navigator & {userAgentData?: {mobile?: boolean}}).userAgentData?.mobile === true || /Android|Mobile/i.test(window.navigator.userAgent);
  const appleStandalone = iosWebKitTouch && ((window.navigator as Navigator & {standalone?: boolean}).standalone === true || window.matchMedia('(display-mode: standalone)').matches);
  const primaryTouchPointer = window.matchMedia('(pointer: coarse)');
  const preferTouchSettings = () => mobile || primaryTouchPointer.matches;
  const audio = 'AudioContext' in window || 'webkitAudioContext' in window;
  const listeners = new Set<() => void>();
  let snapshot: BrowserSessionSnapshot = Object.freeze({locale: detectUiLocale(launcherHomeLocale(entryPath)), runtime: null, playerOpen: false, touchHelpOpen: false, activity: 0, metadataRevision: 0, startupError: null, roomLaunchStage: null, replayViewer: false, th09NetworkOverlayOpen: false, bootTouchPreview: null, bootTouchPreviewImage: undefined});
  let helpSeen = false; try {helpSeen = storage?.getItem('eagler-touch-help-seen-v8') === '1';} catch {}
  let externalInputConfirmed = false;
  try {externalInputConfirmed = storage?.getItem('eagler-external-input-confirmed-v1') === '1';} catch {}
  let touchFireEnabled = true;
  const touchFireState = {getEnabled: () => touchFireEnabled, setEnabled(value: boolean) {touchFireEnabled = value;}};
  let pendingRoomReturnProduct: ProductId | null = null;
  let playerOrientationPending = false;
  let playerRelayout: (() => Promise<boolean>) | null = null;
  let disposed = false, navigation: BrowserNavigationPorts | null = null;
  let pendingHostSelection: HostSelection | null = null;
  let appliedHost: SiteManifest | null = null;
  let runtime: RuntimeService | null = null, frame: HTMLIFrameElement | null = null;
  let runtimeRoom: {roomEpoch:number; runtimeEpoch:number; serial:number} | null = null;
  function restoreRuntimeRoom(graceful: boolean, runtimeEpoch?: number, lobbySerial?: number) {
    const binding = runtimeRoom, service = roomSession?.service;
    if (!binding || runtimeEpoch !== undefined && binding.runtimeEpoch !== runtimeEpoch) return;
    runtimeRoom = null;
    if (service?.getSnapshot().epoch === binding.roomEpoch) return service.restoreRoomOwner(lobbySerial ?? binding.serial, graceful);
  }
  let recoveryInstallation: {request: GameDownload; complete(): void} | null = null;
  let cloudSync:CloudSaveSync|null=null;
  let unbindPixelPerfectDisplay: (() => void) | null = null;
  let replays: ReplayModel | null = null, files: ReturnType<typeof createFileActions> | null = null;
  let midi: ReturnType<typeof createMidiBridge> | null = null;
  let telemetryTimer: number | null = null;
  let gameplayNetwork: ReturnType<typeof createGameplayNetwork> | null = null;
  let roomSession: RoomSession | null = null;
  let activeSettings: SettingsSnapshot | null = null;
  let roomMusicAudible = false;
  let selectedReplayPath: string | undefined;
  let invalidatedSettingsEpoch: number | null = null;
  let roomMusicConsentEpoch: number | null = null;
  let launchAbort: AbortController | null = null, launchPending: Promise<void> | null = null;
  let singleLaunch: {readonly product: ProductId; controller: AbortController} | null = null;
  let localPlay: {product: ProductId; lease: ProductLock} | null = null;
  // Keep a copy read-only across game-version reloads, even if the original
  // writer closes in between. Only a new Start may acquire ownership.
  let temporarySolo: {product: ProductId; notice?: number} | null = null;
  function releaseLocalPlay() {
    const current = localPlay;
    localPlay = null;
    if (temporarySolo?.notice === feedback.getSnapshot().toastRevision) feedback.dismiss();
    temporarySolo = null;
    current?.lease.release();
  }
  function finishLocalPlay(handoff = false) {
    const temporary = temporarySolo !== null;
    releaseLocalPlay();
    if (!temporary) cloudSync?.finished(handoff);
  }
  let updateAbort: AbortController | null = null, optionalAbort: AbortController | null = null, updating = false, downloadingMusic = false, downloadingPackage = false, downloadingLanguage = false;
  let fileDownload: {controller: AbortController; ownsPresentation(): boolean} | null = null;
  let fileRuntimePresentation: (() => boolean) | null = null;
  let appShell: ReturnType<typeof createAppShellService> | null = null;
  let blockingDownload: {label: string; cancel(): Promise<void>} | null = null;
  let unsubscribeRuntime: (() => void) | null = null;
  const temporaryFiles = new Map<ProductId, number>();
  // A repeated open is a new presentation intent even if Player was already open.
  // Completion guards retain identity after launch/preparation busy flags settle.
  let playerIntentRevision = 0;
  let gameUpdates: ReturnType<typeof createGameUpdatePrompt> | null = null;
  const spectatorPlayback = createSpectatorPlayback();
  const playbackWakeLock = createPlaybackWakeLock(document, window.navigator.wakeLock);
  const syncPlaybackWakeLock = () => playbackWakeLock.setWatching(preferTouchSettings() && playbackKeepsScreenAwake(snapshot, spectatorPlayback.getSnapshot()));
  let mountedRoomEpoch: number | undefined;
  function publish(patch: Partial<BrowserSessionSnapshot>) {
    if (disposed) return;
    if (patch.playerOpen === true) playerIntentRevision++;
    const next = {...snapshot, ...patch, ...(patch.playerOpen === false ? {roomPlayerExpanded: false} : {})};
    const current = next.runtime;
    // A retained room preview and its running game share a document. A late
    // update from that document must not label a different room or a file view.
    if (current?.epoch !== snapshot.runtime?.epoch) {
      const room = roomSession?.service.getSnapshot();
      mountedRoomEpoch = room?.room && room.product && current?.epoch != null && current.game === gameIdForProduct(room.product)
        ? room.epoch : undefined;
    }
    const roomDocument = current?.runtimeVariant === 'multiplayer' && !current.fileOnly && !next.replayViewer &&
      mountedRoomEpoch !== undefined && mountedRoomEpoch === roomSession?.service.getSnapshot().epoch;
    next.roomSaveNotice = !roomDocument ? undefined : current.temporarySave ? 'temporarySave'
      : current.legacySaveRisk ? 'legacySaveRisk' : undefined;
    snapshot = Object.freeze(next);
    syncPlaybackWakeLock();
    for (const listener of listeners) listener(); appShell?.notifyActivityChanged(); gameUpdates?.flush();
  }
  const t: Translate = (key, params) => translate(snapshot.locale, key, params);
  const stringTranslate = (key: string, params?: Record<string, string | number>) => {
    if (!isUiMessageKey(key)) throw new Error(`Unknown main translation key: ${key}`);
    return t(key, params);
  };
  const feedback = createFeedbackModel(), decisions = createDecisionStore();
  feedback.translatedStatus(() => t('status.selectGame'));
  const calibration = createNetplayCalibration({timers: window, userAgent: window.navigator.userAgent});
  let roomPreload: {product: ProductId; epoch: number; prepared: PreparedGame} | null = null;
  let roomPreloadTask: Promise<unknown> = Promise.resolve();
  let roomLeaveTask: Promise<void> | null = null;
  let departingRoomCode: string | null = null;
  let returningForRestart = false;
  // The data channel can close before or after Relay confirms a team exit.
  // Retained documents reuse their epoch, so track the exact launch instead.
  const peerCloseToasts = new WeakMap<RuntimeRoomReturnContext, number | 'ended'>();
  function confirmTeamExit(run: RuntimeRoomReturnContext) {
    const revision = peerCloseToasts.get(run);
    peerCloseToasts.set(run, 'ended');
    if (revision === feedback.getSnapshot().toastRevision) feedback.dismiss();
  }
  let replayRoomEpoch: number | null = null;
  function retireChangedSettings() {
    const owner = runtime, current = owner?.getSnapshot();
    if (!owner || !current || invalidatedSettingsEpoch === null) return;
    if (current.epoch !== invalidatedSettingsEpoch || current.launched) {invalidatedSettingsEpoch = null; return;}
    // The sole file owner finishes its transaction before a cold configuration
    // is retired. Never add a second writer or clear a saving game underneath it.
    if (current.fileOperationBusy || current.phase === 'saving' || current.phase === 'launching') return;
    invalidatedSettingsEpoch = null;
    try {owner.cancel(); gameData.clear(); transfer.hide(); midi?.reset();}
    catch (error) {reportError(error);}
  }
  let versionSwitch: Promise<void> | null = null;
  let roomSettingsBaseline: {settings: SettingsSnapshot; epoch: number} | null = null;
  const selectedVersion = (game: GameId) => settings.getGameVersion(game);
  function applyGameAudio(preference: SettingsSnapshot | null) {
    const game = runtime?.getSnapshot().game;
    const selected = game && preference?.gameId !== game ? activeSettings : preference;
    const options = selected?.options ?? DEFAULT_GAME_OPTIONS;
    const musicGain = roomMusicAudible ? 0 : options.bgmVolume / 100;
    runtime?.setAudioLevels(options.bgmVolume / 100, options.sfxVolume / 100, roomMusicAudible);
    midi?.setMusicGain(musicGain);
  }
  // The localStorage getter itself can throw. Keep that distinct from a
  // deliberately in-memory model and retry access on the next edit.
  const gameStorage = storage ?? {
    getItem: (key: string) => window.localStorage.getItem(key),
    setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
    removeItem: (key: string) => window.localStorage.removeItem(key),
  };
  const settings = createGameSettingsModel({storage: gameStorage, onVolumeSaveFailed: () => feedback.toast(t('settings.profileSaveFailed')), onChange: change => {
    applyGameAudio(change.current);
    if(change.current.gameId==='th03'&&change.previous?.options.th03ReducedFlash!==change.current.options.th03ReducedFlash&&runtime?.getSnapshot().game==='th03'&&runtime.getSnapshot().ready){
      void runtime.send('display-options',{reducedFlash:change.current.options.th03ReducedFlash}).catch(reportError);
    }
    const inRoom = roomSession?.service.getSnapshot();
    const preparedRoom = inRoom?.preparation?.status === 'ready' ||
      !!roomPreload && roomPreload.product === inRoom?.product && roomPreload.epoch === runtime?.getSnapshot().epoch;
    if (change.previous && inRoom?.product === change.current.context.productId && inRoom.room &&
        preparedRoom && !runtime?.getSnapshot().launched && (settingsChangeResetsRuntime(change) ||
          change.reason === 'language' && change.previous.language !== change.current.language ||
          change.reason === 'music' && (change.previous.music !== change.current.music || change.previous.musicPreference !== change.current.musicPreference || change.previous.musicPreferenceExplicit !== change.current.musicPreferenceExplicit))) {
      if (change.reason === 'game-version') queueMicrotask(() => {void metadata.refreshInstalled(change.current.gameId);});
      if (!roomSettingsBaseline || roomSettingsBaseline.epoch !== inRoom.epoch) {
        roomSettingsBaseline = {settings: change.previous, epoch: inRoom.epoch};
        publish({roomReloadPending: true});
        roomSession!.service.suspendForSettingsReload();
      }
      return;
    }
    if (!settingsChangeResetsRuntime(change)) return;
    if (change.reason === 'game-version') {
      queueMicrotask(() => {void metadata.refreshInstalled(change.current.gameId).then(() => {
        if (settings.getSnapshot()?.gameId === change.current.gameId) settings.refreshContext(settingsContext(change.current.context.productId, snapshot.locale));
      });});
      if (runtime?.getSnapshot().launched && !snapshot.replayViewer && !change.current.multiplayer && !versionSwitch) {
        // configuredLaunch owns the existing save-sync close barrier. Resource
        // version never changes the Runtime's game/save identity.
        versionSwitch = (async () => {
          while (!disposed && settings.getSnapshot()?.context.productId === change.current.context.productId) {
            const desired = settings.getSnapshot()!.gameVersion;
            let started = false;
            await configuredLaunch(change.current.context.productId, {onStarted() {started = true;}});
            if (!started || settings.getSnapshot()?.gameVersion === desired) break;
          }
        })().catch(reportError).finally(() => {versionSwitch = null;});
        return;
      }
        // A second choice during the save/load barrier is handled by the loop.
        if (versionSwitch && !change.current.multiplayer) return;
    }
    if (change.reason === 'sharing') {const key = change.current.shareSingleplayerSettings ? 'status.shareSettings' : 'status.separateSettings'; feedback.translatedStatus(() => t(key));}
    if (!change.current.multiplayer && change.reason === 'music') {
      const mode = change.current.music;
      feedback.status(t('status.musicMode', {music: musicModeLabel(mode, t)}));
    }
    if (!change.current.multiplayer && change.reason === 'language') {
      const entry = change.current.context.languages.find(value => value.id === change.current.language);
      feedback.status(t('status.selectedLanguage', {language: entry?.title || entry?.id || t('language.fallbackName')}));
    }
    if (!runtime) return;
    const current = runtime.getSnapshot();
    if (current.epoch === null || current.launched) return;
    invalidatedSettingsEpoch = current.epoch;
    launchAbort?.abort(new RuntimeSessionSupersededError()); fileDownload?.controller.abort(new RuntimeSessionSupersededError());
    queueMicrotask(retireChangedSettings);
  }});
  const touchLayout = createTouchLayoutModel({storage}); touchLayout.hydrate();
  const preferences = createSitePreferencesModel({storage});
  const unbindPreferences = bindSitePreferencesToDocument(preferences, { windowObj: window});
  const ports = createBrowserPorts({document, window, baseUrl});
  const startup = createStartupController({document, window, baseUrl,
    preloadLabel: context => t(context === 'lobby' ? 'lobby.loading' : 'preload.aria')});
  const startupError = createStartupErrorModel({translate: t, launched: () => runtime?.getSnapshot().launched === true, copyText: ports.copyText, toast: feedback.toast});
  const crashReportHost = {show: startupError.showReport};
  const crashWindow = window as Window & {__eaglerCrashReportHostV1?: typeof crashReportHost};
  crashWindow.__eaglerCrashReportHostV1 = crashReportHost;
  const transfer = createTransferModel({translate: t,
    context: () => ({epoch: runtime?.getSnapshot().epoch ?? null, launched: runtime?.getSnapshot().launched === true, iosWebKitTouch}),
    frames: {request: callback => window.requestAnimationFrame(callback), cancel: id => window.cancelAnimationFrame(id)},
    ports: {retryMusic: timeout => requiredRuntime().send('retry-music', {}, timeout),
      cancelDownload: async () => {if (fileDownload?.ownsPresentation()) fileDownload.controller.abort(new DOMException('已取消下载', 'AbortError')); else if (updating) updateAbort?.abort(); else if (downloadingMusic || downloadingLanguage) optionalAbort?.abort(); else if (downloadingPackage) launchAbort?.abort(new DOMException('已取消下载', 'AbortError')); else if (blockingDownload) await blockingDownload.cancel(); else launchAbort?.abort(new DOMException('已取消下载', 'AbortError'));},
      playerStatus: feedback.playerStatus, toast: feedback.toast, noteGameDataTransfer: message => gameData.noteTransfer(message)},
  });
  const fetchResource = window.fetch.bind(window);
  const network = createNetworkActivityTracker({fetchImpl: fetchResource, onChange: transfer.networkSnapshot});
  const metadata = createMetadataService({baseUrl, storage, getGameVersion: selectedVersion, indexedDBFactory: window.indexedDB,
    translate: (locale, key, params) => {if (!isUiMessageKey(key)) throw new Error(`Unknown main translation key: ${key}`); return translate(isUiLocale(locale) ? locale : 'zh-CN', key, params);},
    webAudioAvailable: audio, webMidiAvailable: 'requestMIDIAccess' in window.navigator, mobile: preferTouchSettings(), locale: () => snapshot.locale,
    testBuild});
  function settingsContext(product: ProductId, locale: string) {const room = roomSession?.service.getSnapshot(); return {...metadata.settingsContext(product, locale), mobile: preferTouchSettings(), forbidUnlimitedMovement: !!room?.room?.disableCheatMovement && room.seat != null};}
  const rawInitialProduct = directoryEntry ? null : routedProductFromUrl(entryUrl, new Set(PRODUCT_IDS));
  const initialProduct = rawInitialProduct && productEnabledForBuild(rawInitialProduct, testBuild) ? rawInitialProduct : DEFAULT_PRODUCT_ID;
  settings.hydrate(settingsContext(DEFAULT_PRODUCT_ID, snapshot.locale));
  if (initialProduct !== DEFAULT_PRODUCT_ID) settings.hydrate(settingsContext(initialProduct, snapshot.locale));
  function selectGameProfile() {
    const state = settings.getSnapshot();
    if (!state) return;
    const {gameId, useGlobalSettings} = state;
    const suffix = inputSuffix(gameId, useGlobalSettings);
    const keyboard = gameId === 'th075' ? th075Keyboard : gameId === 'th19' ? th19Keyboard : keyboardPreferences;
    const pad = gameId === 'th075' ? th075Gamepad : gameId === 'th19' ? th19Gamepad : gamepad;
    keyboard.selectProfile(suffix);
    pad.selectProfile(suffix);
    if (gameId === 'th09') th09LocalInput.selectProfile(suffix);
    preferences.selectProfile(suffix);
    touchLayout.setGame(gameId, suffix);
  }
  selectGameProfile();
  const unsubscribeGameProfile = settings.subscribe(selectGameProfile);
  // Main9742: one boot-only, non-persisted preview write after routed preferences
  // and before the first real Host reread. It opens no Runtime/history/fullscreen.
  const touchPreview = directoryEntry ? null : entryUrl.searchParams.get('preview');
  if (touchPreview === 'touch' || touchPreview === 'touch-hud') {
    settings.applyBootTouchPreview();
    const game = PRODUCT_GAMES[gameIdForProduct(initialProduct)];
    const artwork = 'cardArtwork' in game && game.cardArtwork ? `url(${JSON.stringify(new URL(`assets/${game.cardArtwork}`, baseUrl).href)})` : 'none';
    publish({bootTouchPreview: touchPreview, bootTouchPreviewImage: artwork, playerOpen: true, touchHelpOpen: touchPreview === 'touch'});
  }
  const syncTouchSettingsOrder = () => {settings.setTouchSettingsPriority(preferTouchSettings()); syncPlaybackWakeLock();};
  primaryTouchPointer.addEventListener('change', syncTouchSettingsOrder);
  const unsubscribeMetadata = metadata.subscribe(() => {
    const current = metadata.getSnapshot();
    if (current.siteManifest && !current.siteManifestError && current.siteManifest !== appliedHost) {
      const firstHost = appliedHost === null, host = current.siteManifest;
      const previousProduct = settings.getSnapshot()!.context.productId;
      let product = previousProduct;
      if (firstHost && rawInitialProduct === 'th128mp' && current.products.includes('th128mp') &&
          routedProductFromUrl(navigation?.routeUrl ?? window.location.href, new Set(['th128mp'])) === 'th128mp') product = 'th128mp';
      const hadSelection = product === 'th128mp' || (pendingHostSelection?.hasSelection ?? navigation?.hasSelection ?? (!!rawInitialProduct && productEnabledForBuild(rawInitialProduct, testBuild)));
      const selectedSingle = hadSelection && !isMultiplayerProductId(product);
      const launched = runtime?.getSnapshot().launched;
      if (!launched && singleLaunch && !current.products.includes(singleLaunch.product)) {
        singleLaunch.controller.abort(new RuntimeSessionSupersededError());
      }
      if (!selectedSingle && (!Object.hasOwn(host.games, gameIdForProduct(product)) || product === 'th128mp' && !current.products.includes(product))) {
        const fallback = Object.keys(PRODUCT_GAMES).find(game => Object.hasOwn(host.games, game)) as ProductId | undefined;
        if (!fallback) throw new Error('Site Manifest 没有可用游戏');
        product = fallback;
        publish({replayViewer: false});
      }
      if (!launched && (firstHost || previousProduct !== product) && current.products.includes(product))
        settings.restoreHostPreferences(settingsContext(product, snapshot.locale));
      appliedHost = host;
      localPackageMaintenance.schedule();
      pendingHostSelection = {productId: product, hasSelection: selectedSingle || hadSelection && current.products.includes(product)};
      if (navigation) {navigation.applyHostSelection(pendingHostSelection); pendingHostSelection = null;}
      if (roomSession?.service.getSnapshot().room && host.shared.netplayRelay) roomSession.service.reconnect();
    }
    const active = settings.getSnapshot();
    if (active && active.context.beautyInstalled !== current.beautyInstalled.has(active.gameId)) {
      settings.refreshContext(settingsContext(active.context.productId, snapshot.locale));
    }
    publish({metadataRevision: snapshot.metadataRevision + 1});
  });
  const localManifest = createLocalProductManifest();
  const localPackageMaintenance = createLocalPackageMaintenance({
    getGames: () => metadata.getSnapshot().siteManifest?.games ?? localManifest.games,
    origin: window.location.origin, onInstalled: metadata.acceptInstalledHint,
    onHydrated: () => publish({metadataRevision: snapshot.metadataRevision + 1}),
    scheduler: {requestFrame: callback => window.requestAnimationFrame(callback), cancelFrame: id => window.cancelAnimationFrame(id),
      setTimer: callback => window.setTimeout(callback, 0), clearTimer: id => window.clearTimeout(id)},
  });
  const preparationNetwork = createPreparationNetwork({foreground: network, baseUrl, translate: t});
  const acquisition = createPackageAcquisition({metadata, baseUrl, getGameLanguage: game => capturedSettings(game).language, getGameVersion: selectedVersion, translate: t, fetchImpl: fetchResource, network: preparationNetwork,
    testBuild,
    onOriginalMusicFailure: (game, reason) => feedback.toast(`${game} | ${t('transfer.localOggPartialFailed', {reason})}`),
    requestPersistence: async () => {try {await window.navigator.storage?.persist?.();} catch {}}});
  const installPreview = isLocalInstallPreview(entryUrl, import.meta.env?.DEV === true) ? createGameInstallPreview(window) : null;
  const installation = createGameInstallation({acquisition,baseUrl,translate:t});
  const downloads = createGameDownloads({
    download: installPreview?.download ?? (async (job, options) => {
      const {game}=job, {onNetwork}=options;
      const tracker = createNetworkActivityTracker({fetchImpl: fetchResource, onChange: onNetwork});
      const result = await installation.download(job,options,(input,init)=>tracker.resourceFetch(input,init,packageNetworkMetadata(game,input,baseUrl,t)));
      if (result === 'already-installed') return;
      if (job.music!==undefined || job.languages!==undefined) {
        const target=settings.getSnapshot()?.gameId===game?settings:createGameSettingsModel({storage:gameStorage});
        const context=settingsContext(game,snapshot.locale);
        if (target===settings) target.refreshContext(context); else target.hydrate(context);
        if (target.getGameVersion(game)===job.version) {
          if (job.music!==undefined) target.setMusic(job.music?'ogg-stream':context.musicAvailability.midiAvailable?'midi':'none');
          if (job.languages!==undefined) target.setLanguage(job.languages[0]??'ja');
        }
      }
    }),
    onFailure({game}, error) {
      feedback.toast(`${PRODUCT_GAMES[game].title} | ${t('downloadTasks.failed')} | ${errorText(error, t)}`, 5000);
    },
  });
  const unsubscribeInstallTransfer = downloads.subscribe(() => transfer.installationSnapshot(downloads.getSnapshot()));
  let sessionStorage: Storage | null = null; try {sessionStorage = window.sessionStorage;} catch {}
  const identity = createMultiplayerIdentityStore({persistentStorage: storage, sessionStorage});
  const sessions = createMultiplayerRoomSessionStore({storage: sessionStorage});
  const relayRouting = createRelayEntryRouting({
    shared: () => directoryEntry ? directory.getSnapshot().siteManifest?.shared : metadata.getSnapshot().siteManifest?.shared,
    createSocket: url => new WebSocket(url),
  });
  const directory = createLobbyDirectory({
    clientSideFiltering: true,
    testBuild,
    loadSiteManifest: signal => loadCompatibleSiteManifest(async file => {
      const response = await window.fetch(new URL(file, baseUrl), {cache: 'no-store', signal});
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
      return response.json();
    }),
    createSocket: url => relayRouting.createSocket(url), memberId: multiplayerMemberId,
    identity, sessions, sessionStorage, translate: t,
    launcherUrl: () => new URL(localeHome(snapshot.locale), baseUrl).href,
    navigateToRoom: url => requiredNavigation().navigateToRoom(url),
    selectedProduct: new URL(window.location.href).searchParams.has('games') ? undefined : new URL(window.location.href).searchParams.get('game') ?? undefined,
    onSelectedProductNormalized: product => requiredNavigation().selectLobbyProduct(product),
  });
  window.addEventListener('pagehide', directory.cancelDisconnectedLeave);
  const networkDiagnostics = createNetworkDiagnosticsModel({ translate: stringTranslate,
    createRelaySocket: url => relayRouting.createSocket(url),
    getRelayUrl: () => {
      const lobby = navigation?.context ? navigation.context === 'lobby' : directoryEntry;
      const host = lobby ? directory.getSnapshot().siteManifest : metadata.getSnapshot().siteManifest;
      const relay = host?.shared.netplayRelay;
      return relay ? buildMultiplayerDiagnosticRelayUrl(relayRouting.resolve(relay)) : '';
    },
    getFallbackIceServers: () => [{urls: ['stun:stun.cloudflare.com:3478']}]});
  const nativeTouch = createTouchNativePorts({document, screen: window.screen, mobile, translate: t});
  const playerGestureTypes = ['contextmenu', 'selectstart', 'dragstart', 'gesturestart', 'gesturechange', 'gestureend'];
  const preventPlayerBrowserGesture = (event: Event) => {
    const player = document.getElementById('player'), target = event.target;
    if (!player?.classList.contains('open') || target instanceof Element && target.closest('#gameDataLinkWindow')) return;
    if (target === player || target instanceof Node && player.contains(target)) event.preventDefault();
  };
  for (const type of playerGestureTypes) document.addEventListener(type, preventPlayerBrowserGesture, {capture: true, passive: false});
  function requiredRuntime() {if (!runtime) throw new Error('Launcher Runtime frame is not attached'); return runtime;}
  function requiredNavigation() {if (!navigation) throw new Error('Launcher Router is not attached'); return navigation;}
  function reportError(error: unknown) {if (error instanceof RuntimeSessionSupersededError) return; feedback.status(errorText(error)); feedback.toast(errorText(error));}
  const externalMidi = createExternalMidiPort({settings, navigator: window.navigator, translate: t, feedback: feedback.toast,
    beforeExternalTakeover: () => midi?.resetSynth(),
    onConfigurationChange() {if (runtime && !runtime.getSnapshot().launched && runtime.getSnapshot().epoch !== null) runtime.cancel();}});
  async function activity<T>(operation: () => Promise<T>): Promise<T> {
    publish({activity: snapshot.activity + 1});
    try {return await operation();} finally {publish({activity: Math.max(0, snapshot.activity - 1)});}
  }
  function capturedSettings(product: ProductId) {
    const current = settings.getSnapshot();
    if (current?.context.productId === product) return current;
    // File operations keep their captured product without rehydrating another
    // visible product's shared settings or overwriting current edits.
    const capture = createGameSettingsModel({storage:gameStorage}); capture.hydrate(settingsContext(product, snapshot.locale));
    return capture.getSnapshot()!;
  }
  function captureFilePresentation(playerIntent = playerIntentRevision) {
    const launchOwnedAtCapture = !!launchAbort;
    return () => !disposed && !launchOwnedAtCapture && playerIntent === playerIntentRevision && !launchAbort;
  }
  async function prepareFiles(product: ProductId, options: {retireRunning?: boolean; ownsPresentation?: () => boolean; signal?:AbortSignal} = {}) {
    const assertCurrent = () => {if(disposed || options.signal?.aborted) throw new RuntimeSessionSupersededError();};
    assertCurrent();
    const game = gameIdForProduct(product);
    const variant = isMultiplayerProductId(product) ? 'multiplayer' : 'normal';
    // Imports retain their enqueue-time context across the Replay queue. Other
    // file tasks capture here. Progress, native UI and Cancel share this owner.
    const ownsPresentation = options.ownsPresentation ?? captureFilePresentation();
    // A write requested during Replay startup joins that preparation instead
    // of replacing its still-loading native document with a file-only Runtime.
    if (replayPreparation && replays?.getSnapshot().productId === product) await replayPreparation.catch(() => {});
    assertCurrent();
    const owner = requiredRuntime(), before = owner.getSnapshot();
    if (before.temporarySave && before.launched && options.retireRunning)
      throw new RuntimeSaveBusyError(t('room.saveInUse'));
    const fileSettings = capturedSettings(product);
    if (before.ready && before.game === game && before.runtimeVariant === variant && !(options.retireRunning && before.launched)) {
      if (before.saveLanguage === saveDirectoryLanguage(product, fileSettings.language)) return;
      if (before.launched) throw new RuntimeSessionSupersededError();
    }
    if (before.epoch !== null && !await owner.close({decide: closeDecision})) throw new RuntimeSessionSupersededError();
    assertCurrent();
    const controller = new AbortController();
    const linked = linkAbortSignals(controller.signal,options.signal);
    let preparationEpoch: number | null = null;
    const ownsCurrentEpoch = () => {
      const current = owner.getSnapshot();
      return current.epoch === null || current.epoch === preparationEpoch && current.game === game && current.runtimeVariant === variant;
    };
    const requireIdle = () => {if (owner.getSnapshot().epoch !== null) throw new RuntimeSessionSupersededError();};
    try {
      const plan = await prepareFilePlan({productId: product, settings: fileSettings, acquisition, baseUrl, translate: t,
        signal: linked.signal, onAcquisitionActivity: active => {
          if (active) {requireIdle(); fileDownload = {controller, ownsPresentation}; if (ownsPresentation()) transfer.setCancellation(t('package.cancelDownload'));}
          else if (fileDownload?.controller === controller) {fileDownload = null; if (ownsCurrentEpoch() && ownsPresentation()) transfer.setCancellation(blockingDownload?.label ?? null);}
        },
        onRuntimePlan: plan => {requireIdle(); if (ownsPresentation()) {transfer.beginRuntime(plan); if (!plan.generation && plan.directPreloadHost) gameData.beginDirectDownload();}},
        onProgress: progress => {if (ownsCurrentEpoch() && ownsPresentation()) transfer.preparationProgress(progress);}});
      // Acquisition owns no native epoch. A newer Start may have acquired one
      // while it waited; never cancel that owner in this operation's catch.
      requireIdle();
      assertCurrent();
      fileRuntimePresentation = ownsPresentation;
      const preparing = owner.prepare(plan, linked.signal);
      preparationEpoch = owner.getSnapshot().epoch;
      const ready = await preparing;
      if (ready.epoch !== owner.getSnapshot().epoch) throw new RuntimeSessionSupersededError();
      if (ready.epoch !== null) temporaryFiles.set(product, ready.epoch);
    } catch (error) {
      // A published-code retry may have advanced this prepare to a later epoch.
      // Runtime owns its failure reset; do not cancel an unproven current owner
      // or replace the original error if a later retry could not retire itself.
      if (error instanceof RuntimeSessionSupersededError || !ownsCurrentEpoch()) throw error;
      if (!owner.getSnapshot().launched) {try {owner.cancel();} catch {} if (ownsPresentation()) {gameData.clear(); transfer.hide();}}
      throw error;
    } finally {linked.dispose();if (fileDownload?.controller === controller) {fileDownload = null; if (ownsCurrentEpoch() && ownsPresentation()) transfer.setCancellation(null);}}
  }
  async function releasePrepared(product: ProductId, expectedEpoch = temporaryFiles.get(product)) {
    const owner = requiredRuntime(), current = owner.getSnapshot();
    if (expectedEpoch === undefined || current.epoch !== expectedEpoch || current.game !== gameIdForProduct(product) || current.launched) return;
    if (await owner.close({decide: closeDecision})) temporaryFiles.delete(product);
  }
  async function closeDecision(error: unknown, signal?: AbortSignal): Promise<'retry' | 'leave' | 'stay'> {
    const choice = await decisions.askDecision({message: t('dialog.saveSyncFailed', {reason: errorText(error, t)}),
      confirmText: t('action.retrySave'), secondaryText: t('action.leaveAnyway'), cancelText: t('action.stayInGame'), tone: 'danger'}, signal);
    return choice === 'confirm' ? 'retry' : choice === 'secondary' ? 'leave' : 'stay';
  }
  type PlayerExit = {nativeExit: boolean; handoff: boolean};
  type PlayerRetirement = {exit?: PlayerExit; released?: Promise<void>};
  let retirement: PlayerRetirement | null = null;
  async function releasePlayerPresentation(graceful: boolean) {
    await restoreRuntimeRoom(graceful);
    await nativeTouch.exitPlayerFullscreen().catch(() => {});
  }
  async function retirePlayer(owner: RuntimeService, exit?: PlayerExit) {
    if (!exit && retirement) return false;
    retirement ??= {};
    const intent = retirement;
    intent.exit ??= exit;
    const current = owner.getSnapshot();
    function releasePlayer() {
      if (!intent.exit) return Promise.resolve();
      intent.released ??= releasePlayerPresentation(!intent.exit.nativeExit && !current.error);
      return intent.released;
    }
    try {
      const closed = await owner.close({
        decide: exit?.handoff ? async () => 'stay' : closeDecision,
        discardUnsaved: !!exit && (exit.nativeExit || !current.launched),
        beforeReset: releasePlayer,
      });
      if (!closed) return false;
      if (!exit) return !intent.exit && !disposed;
      await releasePlayer();
      return true;
    } finally {
      if (retirement === intent) retirement = null;
    }
  }
  async function requestRuntimeClose({nativeExit = false, leaveRoom = false, handoff = false, roomTransition = false, keepReplayWorkspace = false}: {nativeExit?: boolean; leaveRoom?: boolean; handoff?: boolean; roomTransition?: boolean; keepReplayWorkspace?: boolean} = {}): Promise<boolean> {
    const owner = requiredRuntime();
    const currentRoom = roomSession?.service.getSnapshot();
    // A stalled game can outlive the lobby connection. Do not issue a local
    // return, discard the player or advance history until Relay confirms it.
    const decision = !nativeExit && currentRoom?.inputWait && roomSession?.service.confirmInputWaitExit();
    if (decision) {
      const run = owner.getCurrentRoomRun();
      if (!await decision || disposed || runtime !== owner || !run || owner.getCurrentRoomRun() !== run) return false;
      confirmTeamExit(run);
    }
    // A failed native engine can reject room-return while its filesystem still
    // answers sync. Retire it through the ordinary save/close decision below.
    const currentRuntime = owner.getSnapshot();
    const canRetainRoomRuntime = currentRuntime.launched ? currentRuntime.roomReturnSupported : currentRuntime.roomPreview;
    if (!nativeExit && !leaveRoom && !handoff && !currentRuntime.error && canRetainRoomRuntime && !snapshot.replayViewer && currentRoom?.room &&
        (!snapshot.th09NetworkOverlayOpen || owner.getSnapshot().runtimeVariant === 'multiplayer' && owner.getSnapshot().roomReturnSupported)) {
      try {
        if (currentRuntime.launched) await owner.returnToRoom({
          leaveRun: !decision && currentRoom.seat != null && currentRoom.room.phase !== 'lobby' && !snapshot.th09NetworkOverlayOpen,
        });
      }
      catch (error) {reportError(error); return false;}
      await releasePlayerPresentation(true);
      if (snapshot.th09NetworkOverlayOpen) titleNetwork.close(false);
      transfer.hide(); startupError.close(); activeSettings = null;
      publish({playerOpen:false,touchHelpOpen:false,startupError:null,roomLaunchStage:null,spectatorViewer:false});
      return true;
    }
    const replayReturnProduct = snapshot.replayViewer && !keepReplayWorkspace ? navigation?.productId : null;
    // Pending preparation cancellation is fenced before asynchronous acquisition
    // can publish another document. A launched writer remains intact until sync.
    if (!currentRuntime.launched) {
      singleLaunch?.controller.abort(new RuntimeSessionSupersededError());
      launchAbort?.abort(new RuntimeSessionSupersededError());
    }
    if (!await retirePlayer(owner, {nativeExit, handoff})) return false;
    gameData.clear(); if (!roomTransition && !keepReplayWorkspace && titleNetwork.getSnapshot().open) roomSession?.service.resetRoomWithoutNavigation(); titleNetwork.close(false); transfer.hide(); startupError.close(); midi?.reset(); activeSettings = null; selectedReplayPath = undefined;
    if (replayReturnProduct && settings.getSnapshot()?.context.productId !== replayReturnProduct) settings.hydrate(settingsContext(replayReturnProduct, snapshot.locale));
    publish({playerOpen: false, touchHelpOpen: false, startupError: null, roomLaunchStage: null, replayViewer: false, spectatorViewer: false});
    finishLocalPlay(handoff);
    if (replayReturnProduct) replayRoomEpoch = null;
    const returnedRoom = roomSession?.service.getSnapshot();
    if (!keepReplayWorkspace && !leaveRoom && returnedRoom?.room && returnedRoom.room.phase === 'lobby')
      queueMicrotask(() => {
        const currentRoom = roomSession?.service.getSnapshot();
        if (currentRoom?.epoch === returnedRoom.epoch && currentRoom.room?.code === returnedRoom.room?.code)
          roomSession?.service.resourcesChanged();
      });
    return true;
  }
  async function requestReplayManagerClose(): Promise<boolean> {
    // A Replay manager can sit over a normal running game. Only the standalone
    // viewer owns a Runtime that should be closed when its root manager exits.
    return !snapshot.replayViewer || requestRuntimeClose();
  }
  // Only the Leave button can authorize a second way to release a dropped
  // connection. Router transitions and Runtime teardown keep their own rules.
  function leaveRoom(explicit = false): Promise<void> {
    if (roomLeaveTask) return roomLeaveTask;
    if (titleNetwork.getSnapshot().open) {
      if (explicit) roomSession?.service.onDisconnectedLeave(seat => directory.releaseDisconnectedSeat(seat, 'title'));
      titleNetwork.leave();
      return Promise.resolve();
    }
    const service = roomSession?.service;
    if (!service) return Promise.resolve();
    const room = service.getSnapshot();
    if (!room.room) return Promise.resolve();
    const current = () => roomSession?.service === service && service.getSnapshot().epoch === room.epoch;
    roomLeaveTask = Promise.resolve().then(async () => {
      launchAbort?.abort(new RuntimeSessionSupersededError());
      await exitRoomPlayerFullscreen();
      await navigation?.closeRoomFullscreen?.();
      if (disposed || !current()) return;
      if (!await requestRuntimeClose({leaveRoom:true})) return;
      if (!current()) return;
      if (explicit) service.onDisconnectedLeave(directory.releaseDisconnectedSeat);
      service.leave();
    }).catch(reportError).finally(() => {
      roomLeaveTask = null;
      appShell?.notifyActivityChanged();
    });
    return roomLeaveTask;
  }
  async function prepareRoomRoleChange(context: RoomOperationContext): Promise<boolean> {
    try {
      if (!context.isCurrent()) return false;
      const owner = requiredRuntime(), epoch = owner.getSnapshot().epoch;
      if ((owner.getSnapshot().phase === 'launching' || owner.getSnapshot().phase === 'configuring' && owner.getSnapshot().roomPreview) && !owner.getSnapshot().launched) {
        await new Promise<void>((resolve,reject) => {
          const abort = () => {stop();reject(new RuntimeSessionSupersededError());};
          const stop = owner.subscribe(() => {
            if (!['configuring','launching'].includes(owner.getSnapshot().phase) || owner.getSnapshot().launched) {stop();context.signal.removeEventListener('abort',abort);resolve();}
          });
          context.signal.addEventListener('abort',abort,{once:true});
        });
      }
      if (!context.isCurrent() || owner.getSnapshot().epoch !== epoch) return false;
      if ((owner.getSnapshot().launched || owner.getSnapshot().roomPreview) && owner.getSnapshot().runtimeVariant === 'multiplayer') {
        if (!await requestRuntimeClose()) return false;
        if (!context.isCurrent()) return false;
        requiredNavigation().completeRuntimeClose({titleOverlayWasOpen: false});
      }
      return context.isCurrent();
    } catch(error) {reportError(error);return false;}
  }
  const gameData = createGameDataImportModel({acquisition, translate: t,
    getContext: () => ({product: settings.getSnapshot()?.context.productId ?? DEFAULT_PRODUCT_ID,
      roomCode: roomCodeFromUrl(window.location.href) || null, replayViewer: snapshot.replayViewer,
      runtimeEpoch: runtime?.getSnapshot().epoch ?? null,
      runtimeReady: runtime?.getSnapshot().ready === true && !roomPreload, launched: runtime?.getSnapshot().launched === true,
      playerOpen: snapshot.playerOpen, importServer: requiresLocalGameData(metadata.getSnapshot(), gameIdForProduct(settings.getSnapshot()?.context.productId ?? DEFAULT_PRODUCT_ID)),
      fallback: metadata.getSnapshot().siteManifest?.shared.gameDataFallback ?? null}),
    ports: {
      ...ports.gameDataPicker,
      openInstallation(reason) {
        const selected=settings.getSnapshot();if(!selected)return;
        const request={game:selected.gameId,version:selected.gameVersion};
        const owner=runtime,epoch=owner?.getSnapshot().epoch;
        const roomOwner=roomSession?.service,roomState=roomOwner?.getSnapshot();
        recoveryInstallation={request,complete(){
          if(owner && runtime===owner && epoch!==null && owner.getSnapshot().epoch===epoch && !owner.getSnapshot().launched)owner.cancel();
          gameData.finish();transfer.hide();
          if(roomOwner && roomState?.room && roomOwner.getSnapshot().epoch===roomState.epoch && roomOwner.getSnapshot().room?.code===roomState.room.code)roomOwner.resourcesChanged();
        }};
        publish({installationJob:request,installationReason:reason});
      },
      feedback, showGameDataTransfer: transfer.revealGameData,
      packageInstalled(context) {
        const room = roomSession?.service.getSnapshot();
        if (room && room.product === context.product && room.room?.code === context.roomCode && room.preparation?.status === 'ready')
          roomSession!.service.resourcesChanged();
      },
      closePlayer: async () => {const titleOverlayWasOpen = titleNetwork.getSnapshot().open; if (!await requestRuntimeClose()) return false; requiredNavigation().completeRuntimeClose({titleOverlayWasOpen}); return true;},
      resetUnlaunchedRuntime: () => {if (runtime && !runtime.getSnapshot().launched && runtime.getSnapshot().epoch !== null) runtime.cancel();},
      captureUnlaunchedRuntimeReset() {
        const owner = runtime, controller = launchAbort;
        return async expectedEpoch => {
          if (!owner || runtime !== owner || launchAbort !== controller) return;
          const current = owner.getSnapshot();
          if (current.launched || current.epoch !== expectedEpoch) return;
          controller?.abort(new RuntimeSessionSupersededError());
          if (!await owner.close({decide: closeDecision})) throw new Error('Runtime retirement was not completed');
        };
      },
      openPlayer(product) {requiredNavigation().openPlayer(product); publish({playerOpen: true});},
      launchConfigured: () => {const product = settings.getSnapshot()?.context.productId ?? DEFAULT_PRODUCT_ID; return configuredLaunch(product, {replayPath: snapshot.replayViewer ? selectedReplayPath : undefined, multiplayer: isMultiplayerProductId(product) ? snapshot.replayViewer ? {kind: 'replay'} : roomSession?.service.getSnapshot().room ? {kind: 'room', options: roomSession.service.runtimeOptions()} : undefined : undefined});},
      roomPreparationForImport(continuation) {
        const owner = roomSession?.service, captured = owner?.getSnapshot();
        // Main app9664–9668 resumes only the matching interrupted room
        // preparation. An ordinary import must not cancel a ready/loading room.
        if (!owner || !captured?.room || continuation?.kind !== 'install-only' || !captured.product ||
            gameIdForProduct(captured.product) !== settings.getSnapshot()?.gameId ||
            !['cancelled', 'failed', 'importing'].includes(captured.preparation?.status ?? '')) return null;
        const current = () => owner.getSnapshot().epoch === captured.epoch && owner.getSnapshot().room?.code === captured.room?.code;
        return {markImporting() {if (current()) owner.setImporting(true);}, cancelIfImporting() {if (current() && owner.getSnapshot().preparation?.status === 'importing') owner.cancelImport();}, async resume() {if (current()) {owner.setImporting(false); await owner.prepareResources();}}};
      },
      beginBlockingDownload({label, onCancel}) {
        const operation = {label, async cancel() {if (blockingDownload !== operation) return; blockingDownload = null; transfer.setCancellation(null); launchAbort?.abort(new DOMException('已取消下载', 'AbortError')); runtime?.postInput('network-cancel', {}); await onCancel();}};
        blockingDownload = operation; transfer.setCancellation(label);
        return {finish() {if (blockingDownload === operation) {blockingDownload = null; transfer.setCancellation(null);}}, cancel: operation.cancel};
      },
      onActivityChange: () => {
        if(recoveryInstallation && !gameData.getSnapshot().attempt){
          if(snapshot.installationJob===recoveryInstallation.request)publish({installationCompleted:recoveryInstallation.request});
          recoveryInstallation=null;
        }
        publish({});
      },
    },
  });
  const titleNetwork = createTitleNetwork({context: () => ({game: runtime?.getSnapshot().game ?? activeSettings?.gameId ?? 'th06',
    product: activeSettings?.context.productId ?? DEFAULT_PRODUCT_ID,
    launched: runtime?.getSnapshot().launched === true, relayUrl: relayRouting.resolve(metadata.getSnapshot().siteManifest?.shared.netplayRelay ?? '')}),
    translate: stringTranslate, toast: feedback.toast, randomValues: value => {const bytes = new Uint32Array(value.length); window.crypto.getRandomValues(bytes); value.set(bytes); return value;},
    sendNetworkCancel: () => requiredRuntime().cancelTitleNetwork(),
    enterRoom(product, code, created) {if (isMultiplayerProductId(product)) roomSession!.service.enterRoom(product, code, created);},
    leaveRoom() {const game = runtime?.getSnapshot().game; roomSession?.service.resetRoomWithoutNavigation(); if (game) requiredNavigation().leaveTitleRoomRoute(game);},
  });
  const unsubscribeTitle = titleNetwork.subscribe(() => {const state = titleNetwork.getSnapshot(); document.getElementById('player')?.classList.toggle('th09-network-open', state.open); publish({th09NetworkOverlayOpen: state.open}); roomSession?.sync();});
  let roomViewportFullscreen = false;
  const isRoomViewportFullscreen = () => roomViewportFullscreen && snapshot.roomPlayerExpanded === true && !!roomSession?.service.getSnapshot().room;
  const playbackOrientation = () => snapshot.runtime?.spectator === true || snapshot.replayViewer || replays?.getSnapshot().open === true
    ? playbackFullscreenOrientation(window.navigator.userAgent) : undefined;
  const fullscreenChanged = () => {
    const fullscreen = nativeTouch.isFullscreen(), expanded = snapshot.roomPlayerExpanded;
    if (!fullscreen && isRoomViewportFullscreen()) return;
    if (fullscreen) roomViewportFullscreen = false;
    publish({roomPlayerExpanded: fullscreen});
    if (fullscreen) {
      if (!playbackOrientation()) void nativeTouch.probeOrientation().then(() => publish({}));
    }
    else if (expanded && roomSession?.service.getSnapshot().room) navigation?.closeRoomFullscreen?.();
  };
  async function enterRoomPlayerFullscreen(player: HTMLElement, orientation?: TouchLayoutOrientation) {
    navigation?.openRoomFullscreen?.();
    roomViewportFullscreen = appleStandalone;
    publish({roomPlayerExpanded: true});
    if (roomViewportFullscreen) return;
    try {await nativeTouch.enterFullscreen(player, orientation);}
    catch (error) {if (!iosWebKitTouch) throw error;}
    // Keep the fixed Player usable when WebKit lacks or refuses element fullscreen.
    if (iosWebKitTouch && snapshot.roomPlayerExpanded && !nativeTouch.isFullscreen()) {
      roomViewportFullscreen = true;
      publish({});
    }
  }
  async function exitRoomPlayerFullscreen() {
    try {await nativeTouch.exitPlayerFullscreen();} catch (error) {reportError(error);}
    roomViewportFullscreen = false;
    publish({roomPlayerExpanded: false});
  }
  document.addEventListener('fullscreenchange', fullscreenChanged); document.addEventListener('webkitfullscreenchange', fullscreenChanged);
  const settingsActions: SettingsActions = {
    confirm: decisions.askConfirmation, externalMidi, gamepad, th075Gamepad, th19Gamepad, th19Keyboard, th075Keyboard, keyboard:keyboardPreferences, th09Local:th09LocalInput, reportError,
    showAppleNotice: () => requiredNavigation().openInfoDialog('appleRefreshDialog'),
    feedback(message, status) {if (message) feedback.toast(message); if (status) feedback.status(status);},
    file: (action, product) => activity(async () => {if (!files) throw new Error('File service is not attached'); await files.run(action, product);}),
  };
  function reportGameLoaded() {
    const selected = activeSettings ?? settings.getSnapshot();
    feedback.playerStatus(t('runtime.readyStatus'));
    if (selected) feedback.status(t('runtime.readyWithMusic', {game: selected.gameId, music: musicModeLabel(selected.music, t)}));
  }
  function attachFrame(element: HTMLIFrameElement | null) {
    if (!element || element === frame) return;
    if (frame) throw new Error('Launcher cannot replace its live Runtime iframe');
    frame = element;
    let nativeFailure: {epoch: number; reason: string; run: RuntimeRoomReturnContext | null; toastRevision: number} | null = null;
    unbindPixelPerfectDisplay = bindPixelPerfectDisplay(element, () => activeSettings?.options.pixelPerfectEnabled === true);
    runtime = createRuntimeService({frame: element, hostWindow: window, baseUrl, translate: t, network, worker: appShellDeployment ? appShell!.activeWorker() : undefined, onLocalResourceProgress: transfer.localProgress, onWarning: reportError,
      onFileSessionRestart(previous, next) {
        // Preserve a temporary file owner's cleanup across both verification
        // and rollback. A separate launch never inherits that ownership.
        for (const [product, epoch] of temporaryFiles) {
          if (epoch === previous) temporaryFiles.set(product, next);
        }
      },
      temporarySolo: game => temporarySolo?.product === game,
      async confirmLegacyMigration(game, signal) {
        const attempt = singleLaunch;
        const confirmed = await decisions.askConfirmation({
          title: t('cloudSave.legacyMigrationTitle'), message: t('cloudSave.legacyMigrationWarning'),
          confirmText: t('cloudSave.legacyMigrationContinue'), cancelText: t('action.cancel'),
          confirmOnEnter: false,
        }, signal);
        if (!confirmed && !signal.aborted && attempt?.product === game && attempt === singleLaunch)
          attempt.controller.abort(new RuntimeSessionSupersededError());
        return confirmed;
      },
      confirmLegacyExit(_game, signal, preparingRoom) {
        return decisions.askConfirmation({
          title: t(preparingRoom ? 'cloudSave.legacyRoomTitle' : 'cloudSave.legacyExitTitle'), message: t('cloudSave.legacyExitWarning'),
          confirmText: t(preparingRoom ? 'cloudSave.legacyMigrationContinue' : 'cloudSave.legacyExitContinue'), cancelText: t('action.stayInGame'),
          confirmOnEnter: false,
        }, signal);
      },
      confirmLegacyQuit(_game, signal) {
        return decisions.acknowledge({
          title: t('cloudSave.legacyQuitTitle'), message: t('cloudSave.legacyQuitWarning'),
          confirmText: t('cloudSave.legacyQuitContinue'),
        }, signal);
      },
      configureDisplay: (target, controls, current) => {
        if (activeSettings?.gameId !== controls.game) return false;
        // The full canvas owns sampling even when controls are off.
        if (target.core?.eagler_touch_configure && element.contentDocument) setPixelPerfectDisplay(element.contentDocument, false);
        const latest = settings.getSnapshot();
        const configured = latest?.gameId === controls.game ? latest : activeSettings;
        let panel = {bgmVolume: configured.options.bgmVolume, sfxVolume: configured.options.sfxVolume};
        const applyVolume = (music: number, effects: number, source: RuntimeVolumeChange['source']) => {
          const selected = settings.getSnapshot();
          if (!current() || selected?.gameId !== controls.game || selected.useGlobalSettings !== configured.useGlobalSettings) return;
          const previous = target.Module?.eaglerSetGameVolumes ? selected.options : panel;
          const next = {bgmVolume: music, sfxVolume: effects};
          settings.receiveVolumes({previous, next, source});
          panel = next;
        };
        if (target.Module?.eaglerSetGameVolumes)
          target.Module.onGameVolume = (music, effects) => applyVolume(music, effects, 'game');
        return configureGameDisplay(target, controls, configured,
          touchFireState.getEnabled(), (music, effects, fire) => {
            if (!current()) return;
            if (fire !== undefined && fire !== touchFireState.getEnabled()) touchFireState.setEnabled(fire);
            else applyVolume(music, effects, fire === undefined ? 'preview' : 'panel');
          });
      },
      onUpdateReady: (game, epoch) => {
        if (activeSettings?.gameId === game && runtime?.getSnapshot().epoch === epoch)
          gameUpdates?.ready({product:activeSettings.context.productId, gameVersion:activeSettings.gameVersion, epoch});
      },
      onFrameRetired() {
        // Reuse the same React-owned node, but discard the completed game's
        // browsing context and its child-history entries before the next launch.
        const parent = element.parentNode, next = element.nextSibling;
        if (element.isConnected && parent) {element.remove(); parent.insertBefore(element, next);}
      },
      deferRoomMenu(run) {
        const wait = roomSession?.service.getSnapshot().inputWait;
        return (wait === 'sending' || wait === 'failed') && runtime?.getCurrentRoomRun() === run;
      },
      onEvent: (message, context) => {const ownsPresentation = (!context.fileOnly || fileRuntimePresentation?.() !== false) &&
        !(message.event === 'first-frame' && runtime?.getSnapshot().roomInputPending);
      if (ownsPresentation) transfer.runtimeEvent(message); if (ownsPresentation && message.event === 'ready') {nativeFailure=null;gameData.finish();}
      if (ownsPresentation && message.event === 'first-frame' && runtime?.getSnapshot().firstFrame) {reportGameLoaded(); transfer.launchAcknowledged();}
      if (message.event === 'network-request') titleNetwork.open();
      if (!context.fileOnly && message.event === 'runtime-info' && message.netplayInputWaiting !== undefined)
        roomSession?.service.receiveInputWait(message.launchSerial, message.netplayInputWaiting);
      if (message.event === 'runtime-info' && message.netplayTiming) {calibration.record(message.netplayTiming, runtime!.getSnapshot().epoch ?? 0); roomSession?.service.acceptMeasuredTiming(message.netplayTiming);}
      if (!context.fileOnly && message.event === 'runtime-info' && message.netplayRestartRequested === true) {
        const url = runtime?.getLauncherControlContext()?.options?.netplayUrl;
        if (url) roomSession?.service.requestRestart(undefined, Number(new URL(url, baseUrl).searchParams.get('run')));
      }
      const match = message.event === 'runtime-info' && runtimeMatch(message);
      if (match) roomSession?.service.acceptMatch(match);
      if (message.event === 'notice' && typeof message.message === 'string' && message.message) {
        const run = message.netplayDisconnected === true ? runtime?.getCurrentRoomRun() : null;
        const peer = run && !run.spectator && context.epoch === run.epoch && message.launchSerial === run.launchSerial ? run : null;
        if (!peer || peerCloseToasts.get(peer) !== 'ended') {
          feedback.toast(message.message);
          if (peer) peerCloseToasts.set(peer, feedback.getSnapshot().toastRevision);
        }
      }
      if (message.event === 'room-menu' && !returningForRestart && runtime?.getSnapshot().roomPreview && !runtime.getSnapshot().launched) {
        showReturnedRoom(context.epoch);
      }
      if (ownsPresentation && message.event === 'error') {
        const reason=errorText(message.error || t('runtime.startFailed'));
        const run = runtime?.getSnapshot().firstFrame ? runtime.getCurrentRoomRun() : null;
        feedback.playerStatus(reason);feedback.toast(reason,8000);
        nativeFailure = {epoch: context.epoch, reason, run, toastRevision: feedback.getSnapshot().toastRevision};
      }
      if (ownsPresentation && message.event === 'exit') {
        const exitedNormally=message.status==='success'&&(message.code===undefined||message.code===0);
        feedback.playerStatus(t(exitedNormally ? 'runtime.gameExited' : 'runtime.gameExitedAbnormally'));
        if(!exitedNormally){
          feedback.toast(nativeFailure?.epoch===context.epoch?nativeFailure.reason:errorText(message.error||t('runtime.gameExitedAbnormally')),8000);
        }
        const titleOverlayWasOpen = titleNetwork.getSnapshot().open;
        const roomAtExit = roomSession?.service.getSnapshot();
        const leaveRoom = !context.fileOnly && message.returnToMenu === true && roomAtExit?.product && isMultiplayerProductId(roomAtExit.product);
        void requestRuntimeClose({nativeExit: true}).then(closed => {
          if (!closed) return;
          requiredNavigation().completeRuntimeClose({titleOverlayWasOpen});
          // Main's explicit native Return to Menu retires membership after the
          // Player closes. An unrelated/newer room must never inherit that exit.
          const currentRoom = roomSession?.service.getSnapshot();
          if (leaveRoom && currentRoom?.epoch === roomAtExit?.epoch && currentRoom?.room?.code === roomAtExit?.room?.code)
            roomSession?.service.leave();
        }).catch(reportError);
      }}});
    gameplayNetwork = createGameplayNetwork({runtime, timers: window, english: () => snapshot.locale === 'en', translate: stringTranslate,
      context: () => {
        const control = runtime?.getLauncherControlContext(), config = control?.options;
        const room = roomSession?.service.getSnapshot();
        const product = activeSettings?.context.productId ?? DEFAULT_PRODUCT_ID;
        return {product, runtimeVariant: control?.runtimeVariant ?? 'normal', roomCode: room?.room?.code ?? null,
          swarmSelected: room?.room?.swarmSelected === true,
          player: config?.netplayPlayer ?? 0, playerCount: config?.netplayPlayerCount ?? 2,
          inputDelay: config?.netplayInputDelay ?? 0, adonisMode: config?.netplayAdonisMode ?? 0,
          adonisSupported: multiplayerConfigForProduct(product)?.inputTiming?.measuredStartup === true,
          replayViewer: snapshot.replayViewer, spectator: config?.netplaySpectator === true};
      }});
    const telemetry = createNetplayTelemetry({origin: window.location.origin,
      endpoint: () => metadata.getSnapshot().siteManifest?.shared.netplayTelemetry,
      snapshot: () => {
        const state = runtime?.getSnapshot(), token = runtime?.getMidiEventContext();
        const net = gameplayNetwork?.readNativeSnapshot(), config = runtime?.getLauncherControlContext()?.options;
        if (disposed || !state?.launched || !token || !net?.active || net.failed || net.frame == null || net.frame < 0 || net.frame === 4294967295) return null;
        return {identity: token.document, product: activeSettings?.context.productId ?? DEFAULT_PRODUCT_ID,
          players: config?.netplayPlayerCount ?? 2, spectator: net.spectator, transport: net.transport, peers: net.peerState?.peers ?? []};
      }});
    telemetryTimer = window.setInterval(() => {void telemetry.tick();}, 1000);
    midi = createMidiBridge({runtime, external: externalMidi, loadSynth: ports.loadSynth, webAudioAvailable: audio, translate: t,
      frame: element, window, document, playerOpen: () => snapshot.playerOpen});
    applyGameAudio(settings.getSnapshot());
    // An old transport can fail while a restart is saving. The return callback
    // identifies the exact run even if the next game reuses this document.
    const unsubscribeReturn = runtime.subscribeRoomReturns(run => {
      if (nativeFailure?.run !== run) return;
      const {toastRevision} = nativeFailure;
      nativeFailure = null;
      if (feedback.getSnapshot().toastRevision === toastRevision) feedback.dismiss();
    });
    const unsubscribeSnapshot = runtime.subscribe(() => {
      const current = runtime!.getSnapshot();
      if (runtimeRoom && (current.epoch !== runtimeRoom.runtimeEpoch || current.phase === 'error')) {
        void restoreRuntimeRoom(false);
        if (current.epoch === null && current.phase === 'error' && snapshot.playerOpen) {
          void nativeTouch.exitPlayerFullscreen().catch(reportError);
          activeSettings = null; transfer.hide();
          publish({playerOpen:false,touchHelpOpen:false,roomLaunchStage:null,spectatorViewer:false});
          navigation?.completeRuntimeClose({titleOverlayWasOpen:false});
        }
      }
      if (calibration.getSnapshot().epoch !== (current.epoch ?? 0)) calibration.reset(current.epoch ?? 0);
      spectatorPlayback.update(current, current.runtimeInfo.spectatorPlayback);
      applyGameAudio(settings.getSnapshot()); publish({runtime: current}); roomSession?.sync();
      if (invalidatedSettingsEpoch !== null) queueMicrotask(retireChangedSettings);
    });
    unsubscribeRuntime = () => {unsubscribeReturn(); unsubscribeSnapshot();};
    const replayStorage = createReplayStorageReader(() => ({indexedDB: window.indexedDB, keyRange: (window as Window & {IDBKeyRange: typeof IDBKeyRange}).IDBKeyRange}));
    replays = createReplayModel({runtime, prepareFiles, prepareViewer: prepareReplayWorkspace, releasePrepared, translate: stringTranslate,
      storage: {async read(product, selection) {
        const owner = requiredRuntime(), state = owner.getSnapshot(), variant = isMultiplayerProductId(product) ? 'multiplayer' : 'normal';
        // Flush only an already-owned matching Runtime. Never start/replace a
        // game to list or download, and never hydrate an active writer from IDB.
        if (state.ready && state.game === gameIdForProduct(product) && state.runtimeVariant === variant && state.epoch !== null) {
          await owner.withFileSession(state.game, access => access.sync(), {readOnly: true, runtimeVariant: variant, epoch: state.epoch});
        }
        return replayStorage.read(product, {...selection, language: activeSettings?.context.productId === product ? activeSettings.language : capturedSettings(product).language});
      }},
      prompt: (message, initial, validation) => decisions.askText({title: t('action.rename'), confirmText: t('action.rename'), confirmOnEnter: true,
        input: {label: message, defaultValue: initial, ...validation}}), confirm: decisions.askConfirmation,
      download: ports.download, toast: feedback.toast, afterPaint: ports.afterPaint,
      closeViewer: () => {
        if (snapshot.competitionReplay) publish({competitionReplay: undefined});
        if (snapshot.replayViewer) void requestRuntimeClose().catch(reportError);
      },
      afterClose: () => {
        if (replayRoomEpoch !== null && !runtime?.getSnapshot().launched) {
          if (roomSession?.service.getSnapshot().epoch === replayRoomEpoch) roomSession.service.resourcesChanged();
          replayRoomEpoch = null;
        }
        if (snapshot.playerOpen && !snapshot.replayViewer) frame?.focus({preventScroll: true});
      },
      inspect: async (_product, path) => (await requiredRuntime().send('playback', {action: 'inspect', path})).description,
      relocatePlayback: async (product, access, source, target) => {
        await relocateReplayPlayback(requiredRuntime(), product, access.epoch, source, target, access.playback);
        if (selectedReplayPath === source) selectedReplayPath = target;
      },
      watch: async (_product, path, stage) => {await startReplayPlayback(path, {stage});}});
    files = createFileActions({runtime, prepareFiles, releasePrepared,
      onSaveChanged: product => window.dispatchEvent(new CustomEvent('local-score-change', {detail: product})),
      translate: stringTranslate, confirm: decisions.askConfirmation,
      captureRead(product) {
        const playerIntent = playerIntentRevision, launch = launchAbort;
        const selected = settings.getSnapshot()?.context.productId;
        const currentLanguage = () => activeSettings?.context.productId === product ? activeSettings.language : capturedSettings(product).language;
        const language = currentLanguage();
        return {
          language,
          isCurrent: () => !disposed && playerIntent === playerIntentRevision && launch === launchAbort &&
            selected === settings.getSnapshot()?.context.productId && language === currentLanguage(),
          files: selection => readLocalManagedFiles(product, language, window.indexedDB, selection),
          replays: () => replayStorage.read(product, {language}),
        };
      },
      pickFile: ports.pickFile, download: ports.download, feedback, replayMutations: replays.mutations,
      replayManager: {open: async product => {requiredNavigation().openInfoDialog('replayDialog', {replace: true}); await replays!.open(product);},
        refresh: () => replays!.refresh({afterMutation: true}), isOpen: () => replays!.getSnapshot().open, close: () => requiredNavigation().closeInfoDialog('replayDialog')},
      captureImportContext: product => {
        const playerIntent = playerIntentRevision;
        const capturedEpoch = requiredRuntime().getSnapshot().epoch;
        return {
          ownsPresentation: captureFilePresentation(playerIntent),
          assertRuntimeOwnership() {
            const current = requiredRuntime().getSnapshot();
            const ownsFileRuntime = current.epoch !== null && temporaryFiles.get(product) === current.epoch &&
              current.game === gameIdForProduct(product) && current.runtimeVariant === (isMultiplayerProductId(product) ? 'multiplayer' : 'normal') && !current.launched;
            if (disposed || playerIntent !== playerIntentRevision && current.epoch !== null && current.epoch !== capturedEpoch && !ownsFileRuntime) throw new RuntimeSessionSupersededError();
          },
          complete() {
            if (disposed) return;
            // Main app6393–6397 hides Player only after retirement and Replay
            // refresh succeed. An awaited refresh cannot hide a newer Start.
            if (playerIntent === playerIntentRevision && !(snapshot.replayViewer)) publish({playerOpen: false});
            void metadata.refreshInstalled(gameIdForProduct(product));
          },
        };
      }});
    publish({runtime: runtime.getSnapshot()});
  }
  function reloadRoomResources() {
    if (!roomSettingsBaseline) return;
    roomSettingsBaseline = null;
    publish({roomReloadPending: false});
    roomSession!.service.resumeAfterSettingsReload();
  }
  async function confirmTouchInput(mode: PlayerMode, signal?: AbortSignal): Promise<boolean> {
    if (disposed || signal?.aborted) return false;
    if (!mobile || !playerUsesGameInput(mode) || externalInputConfirmed || settings.getSnapshot()?.options.touchEnabled ||
        !(window.navigator.maxTouchPoints > 0 || primaryTouchPointer.matches)) return true;
    const choice = await decisions.askDecision({title: t('touch.disabledInputTitle'), message: t('touch.disabledInputWarning'),
      confirmText: t('touch.enableAndContinue'), secondaryText: t('touch.externalInput'), hideCancel: true}, signal);
    if (disposed || signal?.aborted) return false;
    if (choice === 'confirm') {
      settings.setOption('touchEnabled', true);
      // Accepting the launch prompt also commits its room preparation change.
      // The replacement preparation captures and configures enabled controls.
      reloadRoomResources();
      return true;
    }
    if (choice !== 'secondary') return false;
    externalInputConfirmed = true;
    try {storage?.setItem('eagler-external-input-confirmed-v1', '1');} catch {}
    return true;
  }
  async function confirmMusicWarnings(signal?: AbortSignal) {
    let state = settings.getSnapshot();
    if (!state) return false;
    if (state.music === 'none' && state.context.musicAvailability.audio &&
        !(state.musicPreferenceExplicit && state.musicPreference === 'none')) {
      if (metadata.getSnapshot().phase !== 'ready') await metadata.initialize();
      state = settings.getSnapshot();
      if (disposed || signal?.aborted || !state) return false;
      settings.refreshContext(settingsContext(state.context.productId, snapshot.locale));
      state = settings.getSnapshot();
      if (!state) return false;
    }
    const music = state.music;
    const availability = state.context.musicAvailability;
    // A raw DATA import can still acquire its hosted startup tracks. Let the
    // preparation owner attempt that before reporting a MIDI/no-music fallback.
    const originalMusic = acquisition.getOriginalMusicTask(state.gameId)?.getSnapshot();
    const convertingMusic = originalMusic && !originalMusic.done && originalMusic.generation?.descriptor.revision === availability.installed?.revision;
    if (state.musicPreference.startsWith('ogg') && availability.audio &&
        (convertingMusic || !availability.importServer && availability.remoteOggAdvertised)) return true;
    if (music === 'none' || music === 'midi') {
      const choice = await decisions.askDecision({message: t(music === 'none' ? 'music.noneLaunchWarning' : 'music.midiLaunchWarning'),
        confirmText: t('music.startAnyway'), secondaryText: availability.audio ? t('music.useRecommended') : '', variant: 'music-recommendation'}, signal);
      if (disposed || signal?.aborted) return false;
      if (choice !== 'secondary') return choice === 'confirm';
      if (settings.getSnapshot()?.context.productId !== state.context.productId) return false;
      const pending = acquisition.getOriginalMusicTask(state.gameId);
      const available = resolveMusicAvailability(availability).ogg ||
        !availability.importServer && availability.remoteOggAdvertised || pending && !pending.getSnapshot().done;
      if (!available) {
        publish({installationJob: {game: state.gameId, version: state.gameVersion, music: true}});
        return false;
      }
      settings.setMusic('ogg-stream', {prepare: true});
      if (state.multiplayer && snapshot.roomReloadPending) {reloadRoomResources(); return false;}
      return true;
    }
    return true;
  }
  function preparationIntent(product: ProductId, multiplayer?: MultiplayerPreparation, externalSignal?: AbortSignal, replayPath?: string) {
    const owner = requiredRuntime(), clickSettings = capturedSettings(product), controller = new AbortController();
    const linked = linkAbortSignals(controller.signal, externalSignal), signal = linked.signal;
    let directAttemptId: number | null = null;
    if (!owner.getSnapshot().launched) activeSettings = clickSettings;
    launchAbort = controller; updateAbort = new AbortController(); optionalAbort = new AbortController();
    startupError.close();
    const cancellation = () => {if (launchAbort === controller) {transfer.setCancellation(updating ? t('package.cancelUpdate') : downloadingMusic ? t('music.cancelDownload') : downloadingPackage || downloadingLanguage ? t('package.cancelDownload') : blockingDownload?.label ?? null, (downloadingLanguage || downloadingMusic) && !updating); publish({});}};
    const input: GamePreparationInput & {runtime: RuntimeService; signal: AbortSignal} = {productId: product, settings: clickSettings, acquisition, baseUrl, translate: t,
      signal, multiplayer, replayPath, updateSignal: updateAbort.signal, optionalDownloadSignal: optionalAbort.signal,
      onUpdateActivity: value => {if (launchAbort === controller) {updating = value; cancellation();}},
      onMusicDownloadActivity: value => {if (launchAbort === controller) {downloadingMusic = value; cancellation();}},
      onAcquisitionActivity: value => {if (launchAbort === controller) {downloadingPackage = value; cancellation();}},
      onLanguageDownloadActivity: value => {if (launchAbort === controller) {downloadingLanguage = value; cancellation();}},
      onTransferHide: transfer.hide, onLocalMusicFailure: transfer.localFailure, touchLayout: touchLayout.getSnapshot().saved, runtime: owner,
      onRuntimePlan: plan => {updating = false; transfer.beginRuntime(plan); if (!plan.generation && plan.directPreloadHost) {gameData.beginDirectDownload(); directAttemptId = gameData.getSnapshot().attempt?.id ?? null;}},
      prepareMidi: music => midi!.prepare(music), decideUpdate: value => decisions.askDecision(value, signal),
      onProgress: transfer.preparationProgress, onWarning: feedback.toast, onStatus: feedback.playerStatus,
      onUpdateReady: epoch => gameUpdates?.ready({product, gameVersion:clickSettings.gameVersion, epoch}),
      onBackgroundError: (error, message) => {if (message) console.warn(message, error); else console.warn(error);}};
    return {owner, clickSettings, controller, input,
      skipOptionalDownloads() {
        input.settings = {...clickSettings, language: requiresSaveLanguagePack(clickSettings) ? clickSettings.language : 'ja',
          music: 'none', musicPreference: 'none'};
        optionalAbort?.abort();
      },
      recoverDirectPreloadTimeout(error: unknown) {
        // Main app5979–5982 unlocks the current direct preload before showing
        // its startup failure. Runtime may already have reset its failed epoch;
        // the existing launch/attempt identities fence this presentation instead.
        if (launchAbort === controller && !signal.aborted && directAttemptId !== null &&
            gameData.getSnapshot().attempt?.id === directAttemptId && error instanceof RuntimeWaitTimeoutError &&
            error.waitKind === 'ready') gameData.unlock(t('runtime.loadTimedOutImport'));
      },
      finish({hideTransfer = false}: {hideTransfer?: boolean} = {}) {linked.dispose(); if (launchAbort === controller) {if (hideTransfer) transfer.hide(); launchAbort = null; updateAbort = null; optionalAbort = null; updating = false; downloadingMusic = false; downloadingPackage = false; downloadingLanguage = false; transfer.setCancellation(null); publish({});}}};
  }
  async function configuredLaunch(product: ProductId, intent: {skipOptional?: boolean; multiplayer?: MultiplayerPreparation; replayPath?: string; replayWorkspace?: boolean; signal?: AbortSignal; awaitFirstFrame?: boolean; waitOnInputLoss?: boolean; waitForRoomPath?(current: () => boolean): Promise<void>; throwErrors?: boolean; beforeStart?():Promise<'continue'|'reload'|'cancel'>; onStarted?(epoch: number): void} = {}) {
    const operation = preparationIntent(product, intent.multiplayer, intent.signal, intent.replayPath), {owner, clickSettings, controller} = operation;
    if (intent.skipOptional) operation.skipOptionalDownloads();
    try {
      if (owner.getSnapshot().epoch !== null && !await retirePlayer(owner)) return;
      const input = {...operation.input, replayWorkspace: intent.replayWorkspace};
      let prepared: PreparedGame;
      for (;;) {
        try {prepared = await prepareGame(input); break;}
        catch (error) {
          // Only a fresh single-player attempt may change its save selection.
          // Room checks and reloads after restoring a save must fail in place.
          const attempt = singleLaunch;
          if (!(error instanceof SaveLanguagePackError) || !attempt || attempt.controller.signal !== intent.signal) throw error;
          input.signal.throwIfAborted();
          const choice = await decisions.askDecision({message: error.message, confirmText: t('action.retry'),
            secondaryText: t('language.switchToJapanese'), cancelText: t('action.cancel')}, input.signal);
          input.signal.throwIfAborted();
          if (choice === 'cancel' || settings.getSnapshot()?.context.productId !== product) {
            attempt.controller.abort(new RuntimeSessionSupersededError());
            return;
          }
          if (choice === 'secondary') {
            settings.setLanguage('ja');
            input.settings = {...input.settings, language: 'ja'};
          }
          if (input.optionalDownloadSignal?.aborted) {
            optionalAbort = new AbortController();
            input.optionalDownloadSignal = optionalAbort.signal;
          }
        }
      }
      if(intent.beforeStart){
        if (product === 'th10') activeSettings = {...clickSettings, language: prepared.language};
        transfer.hide();
        const decision=await intent.beforeStart();
        if(decision==='cancel')throw new RuntimeSessionSupersededError();
        if(controller.signal.aborted)throw new RuntimeSessionSupersededError();
        if(decision==='reload'||owner.getSnapshot().epoch!==prepared.runtimeSnapshot.epoch)
          prepared=await prepareGame(input);
      }
      // An update or restore can reopen the document after the original
      // writer has exited. A file view or older page may now own IDBFS.
      if (prepared.runtimeSnapshot.temporarySave && prepared.runtimeSnapshot.runtimeVariant === 'normal' &&
          !intent.replayWorkspace && !snapshot.replayViewer && temporarySolo?.product !== product) {
        finishLocalPlay(true);
        temporarySolo = {product};
      }
      activeSettings = {...clickSettings, music: prepared.music, language: prepared.language};
      // Background work can start on ACK. Room controls and the success
      // announcement also require the current frame and a working path.
      let acknowledged = false;
      const onAcknowledged = () => {
        const current = owner.getSnapshot();
        if (acknowledged || disposed || controller.signal.aborted || current.epoch === null || current.epoch !== prepared.runtimeSnapshot.epoch || !current.launched) return;
        acknowledged = true;
        if (!current.roomInputPending) {
          if (current.firstFrame) {transfer.launchAcknowledged(); reportGameLoaded();}
          frame?.focus({preventScroll: true});
        }
        transfer.setCancellation(null);
        if (current.temporarySave && temporarySolo?.product === product) {
          feedback.toast(t('room.temporarySave'), 6500);
          temporarySolo.notice = feedback.getSnapshot().toastRevision;
        }
        intent.onStarted?.(current.epoch);
        void prepared.startBackground().catch(error => {if (!disposed && owner.getSnapshot().epoch === current.epoch) reportError(error);});
      };
      const unsubscribe = owner.subscribe(onAcknowledged);
      try {await owner.launch({awaitFirstFrame: intent.awaitFirstFrame, waitForRoomPath: intent.waitForRoomPath,
        waitOnInputLoss: intent.waitOnInputLoss}); onAcknowledged();} finally {unsubscribe();}
    } catch (error) {
      if (error instanceof RuntimeSessionSupersededError || controller.signal.reason instanceof RuntimeSessionSupersededError || intent.signal?.aborted) return;
      const attempt = singleLaunch;
      if (error instanceof RuntimeSaveBusyError && intent.beforeStart && attempt && attempt.controller.signal === intent.signal) {
        transfer.hide();
        await decideStart('tab-unavailable', intent.signal);
        attempt.controller.abort(new RuntimeSessionSupersededError());
        return;
      }
      operation.recoverDirectPreloadTimeout(error);
      if (intent.throwErrors) throw error;
      if (await gameData.handleLaunchFailure(error)) return;
      publish({startupError: error}); startupError.show(error, `${clickSettings.gameId} / ${musicModeLabel(clickSettings.music, t)}`); feedback.playerStatus(errorText(error)); feedback.toast(errorText(error));
    } finally {operation.finish();}
  }
  async function showRoomPlayer(context: RoomOperationContext, fullscreen: boolean, allowHelp = false) {
    if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
    activeSettings = capturedSettings(context.product);
    let touchHelpOpen = false; if (allowHelp && activeSettings.options.touchEnabled && !helpSeen) {helpSeen = true; touchHelpOpen = true; try {storage?.setItem('eagler-touch-help-seen-v8', '1');} catch {}}
    publish({playerOpen: true, touchHelpOpen, replayViewer: false, startupError: null});
    const player = document.querySelector<HTMLElement>('#player');
    if (!player) throw new Error('Launcher Player is not mounted');
    player.classList.add('open'); player.setAttribute('aria-hidden', 'false'); document.body.classList.add('player-active');
    if (fullscreen) {
      try {await enterRoomPlayerFullscreen(player);}
      catch (error) {
        // The match has started even if the browser denies native fullscreen.
        feedback.toast(t('fullscreen.autoBlocked', {reason: errorText(error, t)}));
      }
    }
    if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
  }
  function showReturnedRoom(runtimeEpoch: number, lobbySerial?: number) {
    void restoreRuntimeRoom(true, runtimeEpoch, lobbySerial);
    void nativeTouch.exitPlayerFullscreen().catch(reportError);
    activeSettings = null; transfer.hide(); startupError.close();
    publish({playerOpen:false,touchHelpOpen:false,startupError:null,roomLaunchStage:null,spectatorViewer:false});
    requiredNavigation().completeRuntimeClose({titleOverlayWasOpen:false});
  }
  async function launchRoom(context: RoomLaunchContext) {
    const fromTitle = snapshot.th09NetworkOverlayOpen;
    if (fromTitle && requiredRuntime().getSnapshot().runtimeVariant === 'normal') {
      // Older rooms may go directly from Ready to Start without a program check.
      await requiredRuntime().checkTitleSave('verify', context.signal);
      if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
    }
    let coldRestart = false;
    if (!fromTitle) {
      await roomPreloadTask;
      if (roomLeaveTask || !context.isCurrent()) throw new RuntimeSessionSupersededError();
      const owner = requiredRuntime(), retained = owner.getSnapshot();
      coldRestart = context.restarting === true && !retained.roomReturnSupported;
      if (retained.launched && retained.roomReturnSupported && retained.game === gameIdForProduct(context.product) && retained.runtimeVariant === 'multiplayer') {
        returningForRestart = context.restarting === true;
        try { await owner.returnToRoom(); }
        finally { returningForRestart = false; }
        if (!context.isCurrent()) {
          // A peer can fail to reload the agreed program while we are still
          // saving the previous run. Relay has already returned this new serial
          // to the lobby, so hand its socket and the retained menu back together.
          const state = roomSession?.service.getSnapshot(), menu = owner.getSnapshot();
          if (context.restarting && !disposed && !roomLeaveTask && snapshot.playerOpen && runtime === owner &&
              menu.epoch !== null && menu.epoch === retained.epoch && menu.roomPreview && !menu.launched &&
              state?.epoch === context.epoch && state.startSerial === context.snapshot.startSerial &&
              state.room?.phase === 'lobby' && state.room.roomInstance === context.snapshot.room?.roomInstance &&
              state.seat !== null && state.seat === context.snapshot.seat && state.localClientId === context.snapshot.localClientId)
            showReturnedRoom(menu.epoch, state.startSerial);
          throw new RuntimeSessionSupersededError();
        }
      }
      const current = requiredRuntime().getSnapshot(), preloaded = roomPreload;
      const retainedTitle = current.roomPreview && current.game === gameIdForProduct(context.product) && current.runtimeVariant === 'multiplayer';
      if (!coldRestart && (current.phase !== 'prepared' || (!retainedTitle && (!preloaded || preloaded.product !== context.product || preloaded.epoch !== current.epoch)))) {
        // Never replace a missing/stale native preload with a cold launch after
        // synchronized Start. Return the room to its preparation gate instead.
        roomSession?.service.resourcesChanged();
        throw new Error(t('room.resourcesUnavailable'));
      }
    }
    // Native title previews already completed this consent before room-ready;
    // never put a fresh dialog between synchronized Start and network binding.
    const needsMusicConsent = !context.restarting && context.snapshot.seat != null && roomMusicConsentEpoch !== requiredRuntime().getSnapshot().epoch;
    if (needsMusicConsent && !await confirmMusicWarnings(context.signal))
      throw new DOMException(t('room.resourcesCancelled'), 'AbortError');
    if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
    if (needsMusicConsent) roomMusicConsentEpoch = requiredRuntime().getSnapshot().epoch;
    publish({roomLaunchStage: 'runtime', spectatorViewer: context.snapshot.spectatorRequested});
    if (fromTitle) {
      const owner = requiredRuntime();
      if (owner.getSnapshot().runtimeVariant === 'multiplayer' && owner.getSnapshot().roomReturnSupported) await owner.returnToRoom();
      else {
        // The ordinary TH09 title stays open while browsing rooms. Only a
        // committed transition retires that writer and its cloud journal.
        const title = localPlay;
        if (owner.getSnapshot().runtimeVariant === 'normal') await owner.checkTitleSave('handoff', context.signal);
        else await owner.sync();
        if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
        if (!await owner.close({discardUnsaved:true})) throw new RuntimeSessionSupersededError();
        if (title && localPlay === title) {
          releaseLocalPlay();
          cloudSync?.finished();
        }
      }
      if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
      titleNetwork.close(false);
    }
    requiredNavigation().closeRoomPanel(); requiredNavigation().closeRoomSettings();
    await showRoomPlayer(context, !context.restarting && !context.snapshot.spectatorRequested, !context.restarting && context.snapshot.seat != null);
    const owner = requiredRuntime(), preloaded = roomPreload;
    const waitForRoomPath = async (ownsLaunch: () => boolean) => {
      const isCurrent = () => context.isCurrent() && ownsLaunch();
      await gameplayNetwork!.waitForGameplayPath({isCurrent, onFirstFrame() {
        publish({roomLaunchStage: 'path'});
        feedback.playerStatus(t('multiplayer.connection'));
      }});
      if (!isCurrent()) throw new RuntimeSessionSupersededError();
    };
    feedback.playerStatus(t('player.loading'));
    const current = owner.getSnapshot();
    if (current.phase === 'prepared' && current.epoch !== null &&
        (current.roomPreview && current.game === gameIdForProduct(context.product) && current.runtimeVariant === 'multiplayer' ||
          preloaded?.product === context.product && preloaded.epoch === current.epoch)) {
      if (context.agreedGeneration !== undefined && current.codeGeneration !== context.agreedGeneration) {
        roomSession?.service.resourcesChanged();
        throw new Error(t('multiplayer.runtimeVersionMismatch'));
      }
      // The ready-room iframe can predate a change to this player's display option.
      const latestSettings = settings.getSnapshot();
      const roomOptions = gameIdForProduct(context.product) === 'th128' && latestSettings?.context.productId === context.product
        ? {...context.runtimeOptions, limitPresentationTo60: latestSettings.options.frameLimit60Enabled}
        : context.runtimeOptions;
      // The launcher language can also change while the title stays mounted.
      await owner.configurePreparedRoom(current.epoch, {...roomOptions, ...roomReplayOptions(context.product, snapshot.locale)});
      if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
      await owner.launch({waitForRoomPath, waitOnInputLoss:context.waitOnInputLoss});
      if (preloaded?.epoch === current.epoch) void preloaded.prepared.startBackground().catch(reportError);
    } else if (fromTitle || coldRestart) await configuredLaunch(context.product, {
      signal: context.signal, multiplayer: {kind: 'room', options: context.runtimeOptions, agreedGeneration: context.agreedGeneration},
      waitForRoomPath, waitOnInputLoss:context.waitOnInputLoss, throwErrors: true, onStarted: context.onRuntimeStarted,
    });
    else throw new Error(t('room.resourcesUnavailable'));
    if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
    publish({roomLaunchStage: null});
    transfer.launchAcknowledged(); reportGameLoaded(); frame?.focus({preventScroll: true});
    if (multiplayerConfigForProduct(context.product)?.gameOwnsRoomSocket) {
      const state = owner.getSnapshot(), service = roomSession?.service;
      if (service && state.epoch !== null) {
        const binding = {roomEpoch:context.snapshot.epoch, runtimeEpoch:state.epoch,
          serial:Number(new URL(context.runtimeOptions.netplayUrl, baseUrl).searchParams.get('run'))};
        runtimeRoom = binding;
        const moved = await service.transferRoomToGame(binding.serial, url => owner.openRoomSocket(binding.runtimeEpoch, url, binding.serial));
        if (runtimeRoom === binding && !moved) runtimeRoom = null;
        roomSession?.sync();
        gameplayNetwork?.refresh();
      }
    }
  }
  async function checkRoom(context: RoomOperationContext) {
    if (context.product === 'th128mp') {
      // The room already owns its loaded title; this title-only check never
      // fabricates a live opponent or a first gameplay frame.
      await roomPreloadTask;
      const owner = requiredRuntime(), state = owner.getSnapshot();
      if (!context.isCurrent() || state.game !== 'th128' || state.runtimeVariant !== 'multiplayer' || !state.roomPreview)
        throw new Error(t('room.resourcesUnavailable'));
      return;
    }
    if (!await confirmTouchInput('multiplayer', context.signal)) return;
    const owner = requiredRuntime();
    await roomPreloadTask;
    const current = owner.getSnapshot();
    if (current.phase === 'prepared' && current.epoch !== null && current.runtimeVariant === 'multiplayer' &&
        current.game === gameIdForProduct(context.product)) {
      await owner.configurePreparedRoom(current.epoch, {}, {checkGame:true});
      if (!context.isCurrent()) throw new RuntimeSessionSupersededError();
      await showRoomPlayer(context, false);
      await owner.launch({awaitFirstFrame: true});
      if (context.isCurrent()) feedback.status(t('multiplayer.checkGamePassed'));
      return;
    }
    if (owner.getSnapshot().epoch !== null && !await owner.close({decide: closeDecision, discardUnsaved: !owner.getSnapshot().launched})) return;
    await showRoomPlayer(context, false); feedback.playerStatus(t('multiplayer.checkingGame'));
    const operation = preparationIntent(context.product, {kind: 'preflight'}, context.signal);
    try {
      await prepareGameCheck({...operation.input, multiplayer: {kind: 'preflight'}});
      if (context.isCurrent()) feedback.status(t('multiplayer.checkGamePassed'));
    } finally {operation.finish(); if (context.isCurrent()) {await nativeTouch.exitPlayerFullscreen().catch(() => {}); activeSettings = null; selectedReplayPath = undefined; publish({playerOpen: false, roomLaunchStage: null});}}
  }
  async function closeRoomPlayerWithoutSync() {
    launchAbort?.abort(new RuntimeSessionSupersededError());
    await requiredRuntime().close({discardUnsaved: true, beforeReset: () => nativeTouch.exitPlayerFullscreen().catch(() => {})});
    gameData.clear(); transfer.hide(); midi?.reset(); activeSettings = null;
    publish({playerOpen: false, touchHelpOpen: false, roomLaunchStage: null});
  }
  async function finishFailedRoomOperation() {
    if (!requiredRuntime().getSnapshot().launched) {await closeRoomPlayerWithoutSync(); return;}
    await exitRoomPlayerFullscreen();
    navigation?.closeRoomFullscreen?.();
    transfer.hide();
    publish({roomLaunchStage: null, touchHelpOpen: false});
  }
  function showTitleSaveConflict(error: unknown) {
    if (!(error instanceof RuntimeSaveBusyError) || !titleNetwork.getSnapshot().open) return false;
    // The relay's subsequent room-wide notice can replace a transient toast.
    startupError.show(error.message, t('cloudSave.legacyRoomTitle'), true);
    return true;
  }
  async function roomOperationFailed(error: unknown, kind: 'launch' | 'check', context: RoomOperationContext) {
    if (error instanceof RuntimeSessionSupersededError || !context.isCurrent()) return;
    const reason = errorText(error), owner = requiredRuntime();
    if (kind === 'check') {
      await finishFailedRoomOperation();
      if (isGameDataAcquisitionFailure(error)) recoverRoomInstallation(context);
      else startupError.show(error, t('multiplayer.checkGame'), true);
      feedback.status(t('multiplayer.checkGameFailed', {reason})); return; // Room owner emits the original 4000 ms check toast once.
    }
    const cancelled = isAbortError(error) || /已取消下载/.test(reason);
    if (!owner.getSnapshot().launched && cancelled) {await closeRoomPlayerWithoutSync(); feedback.status(t('runtime.downloadCancelled')); return;}
    if (!owner.getSnapshot().launched && isGameDataAcquisitionFailure(error)) {
      publish({roomLaunchStage: null}); feedback.playerStatus(t('runtime.missingResourcesPlayer'));
      await finishFailedRoomOperation(); recoverRoomInstallation(context); feedback.status(t('runtime.missingResourcesLauncher')); feedback.toast(reason); return;
    }
    if (snapshot.roomLaunchStage && snapshot.playerOpen) await finishFailedRoomOperation(); else publish({roomLaunchStage: null});
    if (showTitleSaveConflict(error)) return;
    feedback.status(reason); feedback.playerStatus(reason); feedback.toast(reason);
    const seat = roomSession?.service.getSnapshot().seat;
    startupError.show(error, seat == null ? t('runtime.multiplayerContext', {game: gameIdForProduct(context.product)}) : t('runtime.multiplayerPlayerContext', {game: gameIdForProduct(context.product), player: seat + 1}), true);
  }
  let replayPreparation: Promise<void> | null = null;
  let switchingReplayProduct = false;
  async function startReplayPlayback(path: string, {stage, bytes}: {stage?: number; bytes?: Uint8Array}) {
    publish({replayOpening: true});
    try {
      await requiredRuntime().send('playback', {action: 'open', path,
        ...(stage !== undefined ? {stage} : {}), ...(bytes ? {bytes} : {})});
    } finally {publish({replayOpening: false});}
  }
  function prepareReplayWorkspace(product: ProductId): Promise<void> {
    if (switchingReplayProduct || !replays?.getSnapshot().open) return Promise.reject(new RuntimeSessionSupersededError());
    if (!supportsReplayViewer(product)) return Promise.resolve();
    const owner = requiredRuntime(), state = owner.getSnapshot();
    if (snapshot.replayViewer && state.launched && state.game === gameIdForProduct(product) && state.runtimeVariant === (isMultiplayerProductId(product) ? 'multiplayer' : 'normal')) return Promise.resolve();
    if (replayPreparation) return replayPreparation;
    if (state.launched) return Promise.reject(new Error('请先退出当前游戏'));
    publish({playerOpen: true, replayViewer: true, replayStarting: true, touchHelpOpen: false});
    replayPreparation = configuredLaunch(product, {multiplayer: isMultiplayerProductId(product) ? {kind: 'replay'} : undefined, replayWorkspace: true, awaitFirstFrame: true, throwErrors: true}).then(() => {
      if (!replays?.getSnapshot().open || replays.getSnapshot().productId !== product || !owner.getSnapshot().launched) throw new RuntimeSessionSupersededError();
    }).catch(error => {
      const current = owner.getSnapshot();
      if (!current.launched && current.epoch === null && replays?.getSnapshot().productId === product) publish({playerOpen: false, replayViewer: false});
      throw error;
    }).finally(() => {replayPreparation = null; publish({replayStarting: false});});
    return replayPreparation;
  }
  function openReplayViewer(product: ProductId, path?: string, archive?: ReplayEntry): Promise<void> {
    return (async () => {
      if (!archive && snapshot.competitionReplay) publish({competitionReplay: undefined});
      if (roomSession?.service.suspendPreparation()) replayRoomEpoch = roomSession.service.getSnapshot().epoch;
      if (!replays?.getSnapshot().open || replays.getSnapshot().productId !== product) {requiredNavigation().openInfoDialog('replayDialog', {replace: true}); await replays!.open(product);}
      if (path) {
        if (gameIdForProduct(product) === 'th09') await replays!.watch(path);
        else await replays!.inspect(path);
      }
    })();
  }
  function watchMatchArchive(path: string, bytes: Uint8Array, archive?: ReplayEntry): Promise<void> {
    return activity(async () => {
      const game=archive?.game??'th09',product=(game+'mp') as ProductId;
      await openReplayViewer(product,undefined,archive);
      if(game!=='th09'){
        const local='replay/'+path;
        if(!replays?.getSnapshot().rows.some(row=>row.path===local))await files!.importFile('replay',new File([new Uint8Array(bytes).buffer],path),product);
        await prepareReplayWorkspace(product);
        await startReplayPlayback(local,{});
        if(archive)publish({competitionReplay:archive});
        return;
      }
      await prepareReplayWorkspace(product);
      const owner = requiredRuntime(), epoch = owner.getSnapshot().epoch;
      await startReplayPlayback(path, {bytes});
      if (archive && replays?.getSnapshot().open && owner.getSnapshot().epoch === epoch) publish({competitionReplay: archive});
    });
  }
  const accessMatchReplay: WatchMatchReplay = async (entry, action) => {
    const {duelId,name,game='th09'}=entry;
    const archive = navigation?.infoDialogOpen('replayDialog') ? snapshot.competitionReplay : undefined;
    const key = entry.roundId.replace(':', '-');
    const blob = await accountRequest<Blob>(competitionApi(game).replay(duelId,key), undefined, {responseType:'blob'});
    if (!blob.size || blob.size > COMPETITIONS[game].replayLimit) throw Error(t('file.importStoredTooLarge'));
    const extension = game!=='th09'?COMPETITIONS[game].extension:blob.type === 'application/x-th09-rpyx' ? 'rpyx' : blob.type === 'application/x-th09-rpy' ? 'rpy' : 'th09r';
    const path = `${game}-${duelId}-${key}.${extension}`;
    const bytes = await blob.arrayBuffer();
    if (action === 'download') {
      ports.download(name ? `${name}.${extension}` : path, bytes, 'application/octet-stream');
      return;
    }
    if (archive && (snapshot.competitionReplay !== archive || !navigation?.infoDialogOpen('replayDialog'))) return;
    await watchMatchArchive(path, new Uint8Array(bytes), entry);
  };
  async function importReplayFile(file: File, product: ProductId) {
    if (product === 'th09mp' && /\.th09r$/i.test(file.name)) {
      if (file.size > 1024 * 1024) throw Error(t('file.importStoredTooLarge'));
      await watchMatchArchive(file.name, new Uint8Array(await file.arrayBuffer()));
      return;
    }
    if (!files) throw new Error('File service is not attached');
    await activity(() => files!.importFile('replay', file, product));
  }
  async function switchReplayProduct(product: ProductId): Promise<void> {
    const model = replays, previous = model?.getSnapshot().productId;
    if (!model || !previous || previous === product || !metadata.getSnapshot().products.includes(product)) return;
    const stillOpen = () => model.getSnapshot().open && model.getSnapshot().productId === previous &&
      navigation?.infoDialogOpen('replayDialog');
    await model.mutations.idle();
    if (switchingReplayProduct || !stillOpen()) return;
    switchingReplayProduct = true;
    try {
      const preparing = replayPreparation;
      if (snapshot.replayViewer && !await requestRuntimeClose({keepReplayWorkspace: true})) return;
      await preparing?.catch(() => {});
    } finally {switchingReplayProduct = false;}
    if (!stillOpen()) return;
    requiredNavigation().closeReplayFileLayers();
    await model.open(product);
  }

  function launch(product: ProductId, skipOptional = false): Promise<void> {
    if (launchPending) return launchPending;
    if (!isMultiplayerProductId(product)) {
      if (navigation && (!navigation.hasSelection || navigation.productId !== product)) return Promise.resolve();
      if (settings.getSnapshot()?.context.productId !== product || !metadata.getSnapshot().products.includes(product)) return Promise.resolve();
    }
    let openedRevision: number | undefined;
    launchPending = activity(async () => {
      const owner = requiredRuntime();
      if (owner.getSnapshot().launched) {frame?.focus({preventScroll: true}); return;}
      if (isMultiplayerProductId(product)) {await roomSession!.service.launch(); return;}
      const controller = new AbortController();
      singleLaunch = {product, controller};
      const {signal} = controller;
      cloudSync?.prepareLocalLaunch();
      const game = gameIdForProduct(product);
      const resourceMetadata = metadata.getSnapshot();
      let missing = false;
      if (requiresLocalGameData(resourceMetadata, game)) {
        publish({soloResourceCheck: game});
        try {
          if (productRequiresImport(game) && resourceMetadata.phase !== 'ready') await metadata.initialize();
          missing = requiresLocalGameData(metadata.getSnapshot(), game) && !installedGamePlayable((await acquisition.readCurrent(game)).generation, metadata.getSnapshot().siteManifest);
        } finally {publish({soloResourceCheck: null});}
      }
      if (signal.aborted) return;
      if (missing) {
        publish({startupError: null}); feedback.status(t('package.needImport')); gameData.beginImportRequired(); return;
      }
      if (!await confirmTouchInput('singleplayer', signal) || !skipOptional && !await confirmMusicWarnings(signal)) return;
      signal.throwIfAborted();
      activeSettings = capturedSettings(product);
      requiredNavigation().openPlayer(product);
      let touchHelpOpen = false; if (activeSettings.options.touchEnabled && !helpSeen) {helpSeen = true; touchHelpOpen = true; try {storage?.setItem('eagler-touch-help-seen-v8', '1');} catch {}}
      publish({playerOpen: true, touchHelpOpen, startupError: null});
      openedRevision=playerIntentRevision;
      const player = document.querySelector<HTMLElement>('#player');
      if (!player) throw new Error('Launcher Player is not mounted');
      player.classList.add('open'); player.setAttribute('aria-hidden', 'false'); document.body.classList.add('player-active');
      try {await nativeTouch.enterFullscreen(player);} catch (error) {feedback.toast(t('fullscreen.autoBlocked', {reason: errorText(error)}));}
      signal.throwIfAborted();
      const localChoice = new AbortController();
      const cloud = linkAbortSignals(signal, localChoice.signal);
      const progress = new AbortController();
      const progressSignal = linkAbortSignals(cloud.signal, progress.signal);
      let ready!: () => void;
      const runtimeReady = new Promise<void>(resolve => {ready = resolve;});
      let initialChoice: Promise<void> | undefined;
      let waiting: Promise<void> | undefined;
      let showProgress = true;
      function offerLocalLaunch() {
        if (!showProgress) return;
        initialChoice = decisions.askDecision({
          title: t('cloudSave.waitingTitle'), message: t('cloudSave.waitingMessage'),
          confirmText: t('cloudSave.keepWaiting'), cancelText: t('cloudSave.playBrowserOnly'), progress: true,
        }, progressSignal.signal).then(choice => {
          if (progress.signal.aborted) return;
          if (choice !== 'confirm') {localChoice.abort(); return;}
          waiting = decisions.askDecision({
            title: t('cloudSave.waitingTitle'), confirmText: t('cloudSave.playBrowserOnly'),
            hideCancel: true, progress: true,
          }, progressSignal.signal).then(() => {
            if (!progress.signal.aborted) localChoice.abort();
          });
        });
      }
      async function finishProgress() {
        showProgress = false;
        progress.abort();
        await initialChoice;
        await waiting;
      }
      let legacyScore: Awaited<ReturnType<typeof th10LegacyScore>> = null;
      const waitForLocalSave = coordinatesLocalSave(game);
      const deadline = waitForLocalSave ? null : performance.now() + 2000;
      const cloudResult = cloudSyncReady.then(async () => {
        if (cloud.signal.aborted) return;
        // Let the local writer win before starting cloud review. Otherwise
        // two tabs can take opposite locks. TH10 also needs its final language.
        if (waitForLocalSave) await waitWithAbort(runtimeReady, cloud.signal);
        const awaitRuntime = async () => {
          await waitWithAbort(runtimeReady, cloud.signal);
          await finishProgress();
          cloud.signal.throwIfAborted();
        };
        return cloudSync?.beforeStart(product, cloud.signal, {
          missingGameScore: legacyScore === 'only',
          beforeDecision: awaitRuntime,
          beforeRestore: awaitRuntime,
        });
      }).catch(() => 'continue' as const).finally(finishProgress);
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        if (waitForLocalSave) {
          // Earlier pages only reserve the cloud product. Take that lock
          // before the shell can migrate files, even when accounts are off.
          // With no legacy storage, the runtime still reserves IDBFS itself.
          const lease = await acquireProductSaveLock(product, window.navigator.locks, storage ?? undefined)
            .catch(() => undefined);
          if (signal.aborted || disposed) {lease?.release(); return;}
          if (lease === null && !allowsTemporarySolo(game)) {
            await decideStart('tab-unavailable', signal);
            controller.abort(new RuntimeSessionSupersededError());
            return;
          }
          if (lease === null) temporarySolo = {product};
          if (lease) localPlay = {product, lease};
        }
        await configuredLaunch(product, {
          skipOptional, signal,
          async beforeStart() {
            if (owner.getSnapshot().temporarySave) {
              // The product may be free even though an existing document
              // owns IDBFS. A copy has no cloud review, restore or journal.
              releaseLocalPlay();
              temporarySolo = {product};
              localChoice.abort();
              return 'continue';
            }
            if (product === 'th10') {
              legacyScore = await waitWithAbort(th10LegacyScore(product, saveLanguage(product), window.indexedDB).catch(() => null), signal);
              signal.throwIfAborted();
            }
            ready();
            timeout = setTimeout(offerLocalLaunch, deadline === null ? 2000 : Math.max(0, deadline - performance.now()));
            try {
              const result = await waitWithAbort(cloudResult, cloud.signal) ?? 'continue';
              if (result === 'cancel') controller.abort(new RuntimeSessionSupersededError());
              return result;
            } catch {
              signal.throwIfAborted();
              cloudSync?.deferLaunch(product);
              return 'continue';
            }
          },
          onStarted(epoch) {
            if (temporarySolo?.product === product) return;
            if (legacyScore && !cloudSync?.getSnapshot()?.error) feedback.toast(t('language.legacyScore'), 6500);
            void cloudSyncReady.then(() => {
              const current = owner.getSnapshot();
              if (!disposed && !signal.aborted && current.launched && current.epoch === epoch)
                cloudSync?.started(product, current.saveLanguage);
            });
          },
        });
      } finally {
        clearTimeout(timeout);
        progress.abort();
        localChoice.abort();
        progressSignal.dispose();
        cloud.dispose();
      }
    }).catch(error=>{
      if(!disposed && !singleLaunch?.controller.signal.aborted && !(error instanceof RuntimeSessionSupersededError))throw error;
    }).finally(async () => {
      try{
        if(!disposed && openedRevision===playerIntentRevision && snapshot.playerOpen && singleLaunch?.controller.signal.aborted && !runtime?.getSnapshot().launched){
          if(await requestRuntimeClose())navigation?.completeRuntimeClose();
        }
      } finally {
        singleLaunch = null;
        launchPending = null;
        if (!runtime?.getSnapshot().launched) {
          finishLocalPlay();
        }
        gameUpdates?.flush();
      }
    });
    return launchPending;
  }
  gameUpdates = createGameUpdatePrompt({decisions, translate:t,
    current() {
      const current = runtime?.getSnapshot();
      return current?.launched && current.epoch !== null && activeSettings
        ? {product:activeSettings.context.productId, gameVersion:activeSettings.gameVersion, epoch:current.epoch} : null;
    },
    availability() {
      const current = runtime?.getSnapshot();
      if (current?.phase === 'saving') return 'saving';
      const room = roomSession?.service.getSnapshot();
      const busy = !!launchPending || snapshot.activity > 0 || !!fileDownload || !!blockingDownload ||
        current?.fileOperationBusy === true ||
        room?.launchBusy === true || !!room?.room && room.room.phase !== 'lobby' ||
        settings.getSnapshot()?.context.productId !== activeSettings?.context.productId ||
        settings.getSnapshot()?.gameVersion !== activeSettings?.gameVersion ||
        document.querySelector('dialog[open]') !== null;
      return busy ? 'busy' : 'ready';
    },
    restart(context: GameUpdateContext) {
      const replayWorkspace = snapshot.replayViewer, replayPath = selectedReplayPath;
      launchPending = activity(async () => {
        // Reuse native sync/close and the ordinary preparation owner. A failed
        // save can still choose to stay; never reload the Launcher document.
        if (isMultiplayerProductId(context.product) && roomSession?.service.getSnapshot().room) {
          // The title-room launch path owns its own sync/retirement sequence.
          if (!snapshot.th09NetworkOverlayOpen && !await retirePlayer(requiredRuntime())) return;
          await roomSession.service.launch();
        } else {
          await configuredLaunch(context.product, {replayWorkspace, replayPath,
            multiplayer:isMultiplayerProductId(context.product) ? {kind:'replay'} : undefined, throwErrors:true});
        }
      }).finally(() => {launchPending = null; gameUpdates?.flush();});
      return launchPending;
    }, onError:reportError,
  });
  document.documentElement.lang = snapshot.locale; document.documentElement.dataset.uiLocale = snapshot.locale;
  window.dispatchEvent(new CustomEvent('eagler-ui-locale-change', {detail: {locale: snapshot.locale}}));
  appShell = createAppShellService({baseUrl, deployment: appShellDeployment, serviceWorker: window.navigator.serviceWorker,
    secureContext: window.isSecureContext, translate: stringTranslate, online: () => window.navigator.onLine,
    reload: () => window.location.reload(), timers: window, fetchImpl: window.fetch.bind(window),
    activity: () => ({launched: runtime?.getSnapshot().launched === true, runtimeReady: runtime?.getSnapshot().ready === true,
      runtimeSessionActive: runtime?.getSnapshot().epoch != null, touchLayoutEditing: touchLayout.getSnapshot().isEditing,
      // Runtime clears its epoch before the iframe has unloaded. Reloading
      // the old invitation here would turn an explicit leave into a rejoin.
      blockingOperation: !!roomLeaveTask || !!departingRoomCode || !!blockingDownload || !!fileDownload || updating || downloadingMusic || downloadingPackage || downloadingLanguage,
      gameDataAttempt: !!gameData.getSnapshot().attempt,
      launchInFlight: snapshot.activity > 0 || !!launchPending || roomSession?.service.getSnapshot().launchBusy === true,
      decisionOpen: document.querySelector('dialog[open]') !== null, replayOpen: replays?.getSnapshot().open === true}),
  });
  const appShellOwner = appShell;
  const shellChanged = () => document.body.classList.toggle('app-shell-activation-pending', appShellOwner.getSnapshot().state.activationPending);
  const unsubscribeAppShell = appShellOwner.subscribe(shellChanged); shellChanged();
  const activityObserver = new MutationObserver(() => {appShellOwner.notifyActivityChanged(); gameUpdates?.flush();});
  activityObserver.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  const unsubscribeTouchActivity = touchLayout.subscribe(() => {
    if (touchLayout.getSnapshot().isEditing && snapshot.bootTouchPreview) publish({bootTouchPreview: null, bootTouchPreviewImage: undefined, playerOpen: false, touchHelpOpen: false});
    appShellOwner.notifyActivityChanged();
  });
  const metadataRetry = createMetadataRetry({metadata, window, shell: appShellOwner,
    markBoot: phase => window.__eaglerBoot?.mark(phase),
    onSettled: () => {if (!runtime?.getSnapshot().launched && navigation && !navigation.hasSelection) navigation.syncSelectionFromRoute(); publish({metadataRevision: snapshot.metadataRevision + 1});},
  });
  let roomInstallation: {request: GameDownload; download?: GameDownload; imported?: boolean; signal: AbortSignal; report?: (value: RoomPreparationProgress) => void} | null = null;
  function roomResourceProgress(value: PreparationProgress): RoomPreparationProgress {
    const loaded=value.loaded??value.completed,total=value.totalBytes??value.total;
    return {status:'preparing',stage:value.stage==='package'?'package':'runtime',
      percent:total&&loaded!=null?Math.max(0,Math.min(100,loaded/total*100)):null,
      ...(value.totalBytes?{loaded:value.loaded,total:value.totalBytes}:{}),error:'',title:value.message};
  }
  const roomOptionalDownloadSkip = new WeakSet<AbortSignal>();
  // The install sheet can import in place or queue a download before closing.
  // Resume this room only after both owners release the selected installation.
  function waitForRoomInstallation(context: RoomOperationContext, report?: (value: RoomPreparationProgress) => void) {
    if (context.signal.aborted) return Promise.reject(context.signal.reason);
    const game = gameIdForProduct(context.product);
    const job = {game, version: selectedVersion(game)};
    const owner: NonNullable<typeof roomInstallation> = {request: job, signal: context.signal, report};
    roomInstallation = owner;
    return new Promise<void>((resolve, reject) => {
      let joinedDownload = false;
      const finish = () => {
        listeners.delete(check);
        unsubscribe();
        context.signal.removeEventListener('abort', check);
        if (roomInstallation === owner) roomInstallation = null;
        if (context.signal.aborted) {
          if (snapshot.installationJob === job) publish({installationJob: null});
          if (owner.download) downloads.cancelJob(owner.download);
          reject(context.signal.reason);
          return;
        }
        const queue = downloads.getSnapshot();
        if (joinedDownload ? matches(queue.cancelled) : !owner.imported) {
          reject(new DOMException(t('room.resourcesCancelled'), 'AbortError'));
          return;
        }
        const failure = joinedDownload && queue.failed.find(matches);
        if (failure) reject(new Error(errorText(failure.error, t), {cause: failure.error}));
        else resolve();
      };
      const matches = (item: GameDownload | null) => item?.game === job.game && item.version === job.version;
      const check = () => {
        if (context.signal.aborted) return finish();
        const queue = downloads.getSnapshot();
        if ([queue.active, ...queue.pending].some(matches)) {joinedDownload = true; return;}
        if (snapshot.installationJob === job) return;
        finish();
      };
      const onQueue = () => {
        check();
        const queue = downloads.getSnapshot();
        if (!context.isCurrent() || !matches(queue.active)) return;
        const progress = gameDownloadProgress(queue);
        report?.({status: 'preparing', stage: 'package', percent: progress.percent, title: t('room.preparingResources'),
          loaded: progress.loaded, total: progress.total ?? undefined, error: ''});
      };
      const unsubscribe = downloads.subscribe(onQueue);
      listeners.add(check);
      context.signal.addEventListener('abort', check, {once: true});
      const queue = downloads.getSnapshot();
      if (![queue.active, ...queue.pending].some(matches)) publish({installationJob: job});
      onQueue();
    });
  }
  function recoverRoomInstallation(context: RoomOperationContext) {
    const game = gameIdForProduct(context.product);
    void waitForRoomInstallation(context).then(async () => {
      if (!context.isCurrent()) return;
      const installed = await acquisition.readCurrent(game, {gameVersion: selectedVersion(game)});
      if (context.isCurrent() && installed.generation) roomSession?.service.retryPreparation();
    }).catch(error => {if (context.isCurrent() && !isAbortError(error)) reportError(error);});
  }
  const roomPreparation = createRoomPreparation({acquisition, requestInstallation: waitForRoomInstallation, metadataReady: metadata.initialize, baseUrl, translate: t,
    activeWorker: () => appShellOwner.activeWorker(), network});
  roomSession = createRoomSession({document, window, storage, identity, sessions, memberId: multiplayerMemberId,
    th128LocalRoomAvailable: () => metadata.getSnapshot().products.includes('th128mp'),
    publicRelayUrl: () => metadata.getSnapshot().siteManifest?.shared.netplayRelay ?? '',
    createSocket: url => relayRouting.createSocket(url), relayUrl: () => relayRouting.resolve(metadata.getSnapshot().siteManifest?.shared.netplayRelay ?? ''),
    settingsModel: settings, sitePreferences: preferences, runtime: () => runtime, replayViewer: () => snapshot.replayViewer,
    titleOverlayOpen: () => snapshot.th09NetworkOverlayOpen,
    onMusicAudibleChange(audible) {
      roomMusicAudible = audible;
      applyGameAudio(settings.getSnapshot());
    },
    settings: () => {
      const current = settings.getSnapshot();
      return {
        touchEnabled: current?.options.touchEnabled === true,
        touchMovementMode: current?.options.touchMovementMode ?? DEFAULT_GAME_OPTIONS.touchMovementMode,
        replayAutoSave: current?.context.productId === roomSession?.service.getSnapshot().product ? current?.replayAutoSave : undefined,
        mobileDevice: mobile, iceServers: [{urls: ['stun:stun.cloudflare.com:3478']}],
      };
    },
    setMovementMode: mode => settings.setOption('touchMovementMode', mode), decisions, translate: t, notify: feedback.toast,
    prepareResources(context, report) {
      if (context.checkingRestart) return roomPreparation.prepare(context, report).then(result => result?.agreement);
      cloudSync?.prepareLocalLaunch();
      const task = roomPreloadTask.catch(() => {}).then(async () => {
        async function presentPreview(epoch: number) {
          const owner = requiredRuntime();
          if (owner.getSnapshot().roomPreviewSupported && roomSession?.service.getSnapshot().seat != null && roomMusicConsentEpoch !== epoch) {
            if (!await waitWithAbort(confirmMusicWarnings(context.signal), context.signal)) throw new DOMException(t('room.resourcesCancelled'), 'AbortError');
            if (!context.isCurrent()) return;
            roomMusicConsentEpoch = epoch;
          }
          if (!context.isCurrent() || owner.getSnapshot().roomPreview) return;
          // Runtime title previews are optional; a prepared iframe can still start a room.
          if (owner.getSnapshot().roomPreviewSupported)
            await waitWithAbort(owner.prepareRoomPreview(epoch), context.signal);
          if (!context.isCurrent()) return;
          const prepared = roomPreload;
          if (owner.getSnapshot().roomPreview && prepared?.epoch === epoch)
            void prepared.prepared.startBackground().catch(reportError);
          const updateReady = await waitWithAbort(owner.checkPreparedCodeUpdate(epoch), context.signal);
          if (!context.isCurrent()) return;
          if (updateReady) feedback.toast(t('update.readyMessage'), 6000);
          reportGameLoaded();
        }
        if (!context.isCurrent()) return;
        const mode = classifyPlayerMode({multiplayer: true, spectator: roomSession?.service.getSnapshot().spectatorRequested});
        if (!await confirmTouchInput(mode, context.signal)) {
          if (!context.isCurrent()) return;
          throw new DOMException(t('room.resourcesCancelled'), 'AbortError');
        }
        if (!context.isCurrent()) return;
        const preparedResources = await waitWithAbort(roomPreparation.prepare(context, report), context.signal);
        if (!preparedResources || !context.isCurrent()) return;
        const {agreement, reinstalled} = preparedResources;
        const cached = roomPreload, current = runtime?.getSnapshot();
        if (current?.launched && !titleNetwork.getSnapshot().open) return agreement;
        // The requested plan cannot attest which program a retained document actually loaded.
        const generation = current?.codeGeneration ?? (context.agreedGeneration === undefined && cached?.epoch === current?.epoch
          ? cached?.prepared.plan.multiplayerProgram?.generation : undefined);
        if (!reinstalled && current?.game === gameIdForProduct(context.product) &&
            current.runtimeVariant === 'multiplayer' && current.phase === 'prepared' &&
            (current.roomPreview || cached?.product === context.product && cached.epoch === current.epoch) &&
            generation === agreement?.runtimeGeneration) {
          await presentPreview(current.epoch!);
          // Ready verifies the current program without reloading unchanged DATA,
          // localization or music that the room already prepared on entry.
          return agreement;
        }
        const operation = preparationIntent(context.product, {kind: 'room-preload'}, context.signal);
        const skipOptional = roomOptionalDownloadSkip.has(context.signal);
        if (skipOptional) operation.skipOptionalDownloads();
        let preparingResources = true;
        try {
          const owner = operation.owner;
          const launched = owner.getSnapshot().launched;
          report({status: 'preparing', stage: 'package', percent: null, error: '', title: t('room.preparingResources')},
            launched ? undefined : 'reload');
          if (launched) {
            await waitWithAbort(prepareRoomResourcePlan(operation.input), context.signal);
            if (context.isCurrent() && context.product === 'th09mp' && titleNetwork.getSnapshot().open &&
                owner.getSnapshot().runtimeVariant === 'normal') {
              const state = roomSession?.service.getSnapshot();
              // The host can start preparing before the relay's first roster.
              const creating = state?.room?.created && state.room.phase === undefined;
              const preparing = !context.agreedGeneration && !state?.launchBusy && (creating || state?.room?.phase === 'lobby');
              await owner.checkTitleSave(preparing ? 'prepare' : 'verify', context.signal);
            }
            return agreement;
          }
          if (owner.getSnapshot().epoch !== null) await owner.close({discardUnsaved: true});
          if (!context.isCurrent()) return;
          const prepared = await waitWithAbort(prepareGame({...operation.input,
            multiplayer: {kind: 'room-preload', runtimeGeneration: agreement?.runtimeGeneration, agreedGeneration: context.agreedGeneration},
            onProgress(value) {if (!context.isCurrent()) return; operation.input.onProgress?.(value);
              if (!preparingResources) return;
              report(roomResourceProgress(value));},
            onRuntimePlan(plan) {operation.input.onRuntimePlan?.(plan); report({status: 'preparing', stage: 'runtime', percent: null, error: '', title: t('room.preparingRuntime')});},
          }), context.signal);
          if (!context.isCurrent()) return;
          if (context.agreedGeneration !== undefined && prepared.runtimeSnapshot.codeGeneration !== context.agreedGeneration)
            throw new Error(t('multiplayer.runtimeVersionMismatch'));
          roomPreload = {product: context.product, epoch: prepared.runtimeSnapshot.epoch!, prepared};
          preparingResources = false;
          if (skipOptional) roomMusicConsentEpoch = roomPreload.epoch;
          await presentPreview(prepared.runtimeSnapshot.epoch!);
          if (context.product === 'th10mp' && prepared.language === 'lang_zh-hans') {
            const legacy = await waitWithAbort(th10LegacyScore(context.product, prepared.language, window.indexedDB).catch(() => null), context.signal);
            if (legacy && context.isCurrent()) feedback.toast(t('language.legacyScore'), 6500);
          }
          return agreement;
        } finally {operation.finish({hideTransfer: true});}
      });
      roomPreloadTask = task;
      return task;
    },
    releasePreparedResources() {
      const preloaded = roomPreload; roomPreload = null;
      if (preloaded && runtime?.getSnapshot().epoch === preloaded.epoch && !runtime.getSnapshot().launched && !runtime.getSnapshot().fileOperationBusy)
        runtime.cancel();
    },
    preparationFailed(error, context) {
      if (isGameDataAcquisitionFailure(error)) recoverRoomInstallation(context);
      else if (!showTitleSaveConflict(error)) feedback.toast(errorText(error), 4000);
    },
    beginManualImport: recoverRoomInstallation,
    beforePreparationRetry() {const attempt = gameData.getSnapshot().attempt; if (attempt?.manual && attempt.continuation?.kind === 'install-only') gameData.clear();},
    launch: launchRoom, checkGame: checkRoom, beforeRoleChange: prepareRoomRoleChange,
    onTeamExit(run) {
      const owner = runtime, room = roomSession?.service.getSnapshot();
      if (!owner || !room || !snapshot.playerOpen || owner.getCurrentRoomRun() !== run) return;
      confirmTeamExit(run);
      if (!owner.getSnapshot().roomReturnSupported) {
        void requestRuntimeClose().then(closed => {
          const current = roomSession?.service.getSnapshot();
          if (closed && !disposed && runtime === owner && !snapshot.playerOpen &&
              current?.epoch === room.epoch && current.startSerial === room.startSerial)
            requiredNavigation().completeRuntimeClose({titleOverlayWasOpen:false});
        }).catch(reportError);
        return;
      }
      // The gameplay stream may have closed first. Its failure alone is not
      // a team decision, and the retained menu can still answer this command.
      void owner.returnToRoom().then(() => {
        const after = owner.getSnapshot(), current = roomSession?.service.getSnapshot();
        if (!disposed && snapshot.playerOpen && runtime === owner && after.epoch === run.epoch &&
            after.roomPreview && !after.launched && current?.epoch === room.epoch && current.startSerial === room.startSerial)
          showReturnedRoom(run.epoch, room.startSerial);
      }).catch(reportError);
    },
    canReuseRuntime: () => !roomLeaveTask && (titleNetwork.getSnapshot().open || runtime?.getSnapshot().roomReturnSupported === true && runtime.getSnapshot().runtimeVariant === 'multiplayer'), operationFailed: roomOperationFailed, isLaunched: () => !!roomLeaveTask || runtime?.getSnapshot().launched === true,
    routes: {restore: input => requiredNavigation().restoreRoomRoute(input), enter: input => {requiredNavigation().enterRoomRoute(input); feedback.translatedStatus(() => t(input.created ? 'status.roomCreated' : 'status.roomJoined', {code: input.code}));},
      switchProduct: input => {
        const epoch = roomSession!.service.getSnapshot().epoch;
        void (async () => {
          if (!await requestRuntimeClose({leaveRoom:true, roomTransition:true}) || roomSession!.service.getSnapshot().epoch !== epoch) return;
          requiredNavigation().switchRoomProduct(input);
        })().catch(reportError);
      },
      settleInvite: () => requiredNavigation().settleRoomInvite(), leave: input => {
        // Main758–761 carries terminal closure copy into the directory's
        // persistent notice. Store it before that destination resumes.
        if (input.message && !input.removed) {
          try {sessionStorage?.setItem('eagler-lobby-message', input.message);} catch {}
        }
        // The Router may still be loading the directory after leave() returns.
        departingRoomCode = roomCodeFromUrl(navigation?.routeUrl ?? window.location.href) || null;
        const destination = requiredNavigation().leaveRoomRoute(input);
        if (!input.message && destination === 'options') {
          pendingRoomReturnProduct = settings.getSnapshot()!.context.productId;
          publish({});
        }
        if (input.removed && input.message) void decisions.askDecision({title:input.message, confirmText:t('action.confirm'), tone:'danger', hideCancel:true});
        else if (input.message && destination === 'options') feedback.toast(input.message);
      }},
  });
  const room = roomSession;
  let spectatorEntry = '';
  const unsubscribeRoom = room.service.subscribe(() => {
    const current = room.service.getSnapshot();
    if (current.room) directory.cancelDisconnectedLeave();
    if (roomSettingsBaseline && (!current.room || current.epoch !== roomSettingsBaseline.epoch)) {
      roomSettingsBaseline = null;
      publish({roomReloadPending: false});
    }
    settings.setMovementRestriction(!!current.room?.disableCheatMovement && current.seat != null);
    const entry = current.spectatorRequested && current.room ? `${current.product}:${current.room.code}:${current.startSerial}` : '';
    if (entry !== spectatorEntry) {spectatorEntry = entry; publish({spectatorViewer: !!entry});}
    else publish({});
  });
  function restoreRoomFromUrl(url: string): Promise<void> {
    const expected = resolveRoomInvite(url); if (!expected?.r) return Promise.resolve();
    if (expected.g === 'th128mp' && !metadata.getSnapshot().products.includes('th128mp')) {
      if (metadata.getSnapshot().phase === 'ready') return Promise.resolve();
      return metadata.initialize().then(() => {
        const currentUrl = navigation?.routeUrl ?? window.location.href;
        const current = resolveRoomInvite(currentUrl);
        if (!disposed && current?.g === expected.g && current.r === expected.r && metadata.getSnapshot().products.includes('th128mp'))
          return restoreRoomFromUrl(currentUrl);
      });
    }
    const existing = room.service.getSnapshot();
    // Retained membership is independent of later Host business fallback.
    if (existing.room?.code === expected.r && existing.product === expected.g) return Promise.resolve();
    const businessProduct = settings.getSnapshot()!.context.productId;
    // Host metadata can arrive after the invite. Keep its game identity even
    // when a test-only product is not yet available in the initial catalog.
    const selected = isMultiplayerProductId(expected.g) ? expected.g
      : isMultiplayerProductId(businessProduct) ? businessProduct : DEFAULT_MULTIPLAYER_PRODUCT_ID;
    if (!disposed) {
      settings.hydrate(settingsContext(selected, snapshot.locale));
      room.service.restoreInvite(url, selected);
    }
    return Promise.resolve();
  }
  let initializationPromise: Promise<void> | null = null;
  function initialize() {
    if (initializationPromise) return initializationPromise;
    // Initial main room restoration is synchronous and precedes the first
    // asynchronous Host application; the metadata owner reconnects afterward.
    if (!directoryEntry) void restoreRoomFromUrl(entryUrl.href);
    localPackageMaintenance.schedule();
    initializationPromise = metadataRetry.initialize();
    return initializationPromise;
  }
  const saveLanguage = (product: ProductId) =>
    activeSettings?.context.productId === product && (snapshot.playerOpen || singleLaunch?.product === product)
      ? activeSettings.language : capturedSettings(product).language;
  const cloudSaveLanguage = (product: ProductId) => saveDirectoryLanguage(product, saveLanguage(product));
  // A background upload may belong to a different directory from the one
  // currently mounted for file management. Read its committed files directly.
  const readLocalSaves: LocalSaveReader = (product, names, queuedLanguage) => queuedLanguage
    ? readLocalSaveFiles(product, names, queuedLanguage, window.indexedDB)
    : collectLocalSaveFiles({product, names, language: saveLanguage(product), indexedDB: window.indexedDB, runtime});
  async function decideStart(kind: 'other-device' | 'tab-unavailable', signal: AbortSignal) {
    const remote = kind === 'other-device';
    return await decisions.askDecision({
      title: t(remote ? 'cloudSave.otherPlayTitle' : 'cloudSave.tabHandoffFailed'),
      message: t(remote ? 'cloudSave.otherPlayUnfinished' : 'cloudSave.sameBrowserActive'),
      confirmText: t(remote ? 'cloudSave.continueAndOverwrite' : 'cloudSave.stopAndCheck'),
      cancelText: t('cloudSave.stopAndCheck'),
      hideCancel: !remote,
      tone: remote ? 'danger' : 'normal',
    }, signal) === 'confirm';
  }
  const cloudSyncReady=accountsEnabled&&storage ? import('../services/cloud-save-sync').then(({createCloudSaveSync})=>{
    if(disposed)return;
    cloudSync=createCloudSaveSync({storage:storage!,read:readLocalSaves,isRunning:()=>!!runtime?.getSnapshot().launched||!!launchPending||!!roomSession?.service.getSnapshot().room,isPlaying:()=>!!runtime?.getSnapshot().launched,notify:key=>feedback.toast(t(key)),
      download: ports.download,
      saveLanguage: cloudSaveLanguage,
      readForLaunch:(product,names)=>readLocalSaveFiles(product,names,saveLanguage(product),window.indexedDB),
      decideStart,
      playerLock: product => localPlay?.product === product ? localPlay.lease : null,
      async closeForHandoff(product) {
        if (localPlay?.product === product || temporarySolo?.product === product) return false;
        const current = runtime?.getSnapshot();
        if (!current?.launched || snapshot.replayViewer || current.game !== gameIdForProduct(product) ||
            current.runtimeVariant !== 'normal') return false;
        if (!await requestRuntimeClose({handoff: true})) return false;
        navigation?.completeRuntimeClose();
        return true;
      },
      async retirePrepared(product) {
        const current = runtime?.getSnapshot();
        if (!runtime || !current || current.epoch === null) return true;
        if (current.launched || current.game !== gameIdForProduct(product) || current.runtimeVariant !== 'normal') return false;
        return runtime.close({discardUnsaved: true});
      },
      async restore(product,snapshot,signal,allowedFiles,preparing=false,beforeWrite){
        const language = cloudSaveLanguage(product);
        const {readCloudSaveArchive,writeCloudSaveArchive}=await import('../services/cloud-save-restore');
        let archive=await readCloudSaveArchive(snapshot,signal,allowedFiles);
        if (product === 'th10' && language !== undefined) {
          // Verify the original archive before mapping its labels. The writer
          // also removes absent files, so never give it the legacy c path.
          const targets = localSaveTargets(product, allowedFiles, language);
          const selected: typeof archive = Object.create(null);
          for (const {name, path} of targets) {
            const bytes = archive[name];
            if (Object.hasOwn(archive, name) && bytes !== undefined) selected[path] = bytes;
          }
          archive = selected;
          if (!Object.hasOwn(archive, PRODUCT_GAMES.th10.storage.scoreFile)) throw new Error(t('cloudSave.restoreFailed'));
          allowedFiles = targets.map(({path}) => path);
        }
        await beforeWrite?.();
        const changedLanguage = () => language !== cloudSaveLanguage(product);
        if (runtime?.getSnapshot().launched || !preparing&&launchPending || signal.aborted || changedLanguage()) throw new RuntimeSessionSupersededError();
        await prepareFiles(product,{signal});
        const owner = requiredRuntime(), epoch = owner.getSnapshot().epoch;
        if (epoch === null) throw new RuntimeSessionSupersededError();
        let writing: Promise<void> | undefined;
        try {
          if (signal.aborted || changedLanguage() || owner.getSnapshot().saveLanguage !== language) throw new DOMException('Cancelled','AbortError');
          await owner.withFileSession(gameIdForProduct(product), access => {
            if (changedLanguage() || owner.getSnapshot().saveLanguage !== language) throw new RuntimeSessionSupersededError();
            writing = writeCloudSaveArchive(access, archive, signal, allowedFiles);
            return writing;
          }, {runtimeVariant:'normal', epoch});
        } catch (error) {
          // Losing the frame can reject the session before the writer has
          // reported whether its rollback was verified.
          if (error instanceof RuntimeSessionSupersededError) await writing;
          throw error;
        } finally {
          if (temporaryFiles.get(product) === epoch) await releasePrepared(product, epoch);
        }
      },
      async decide(kind,product,signal,comparison,context,reviewLanguage){
        if(signal?.aborted)return 'cancel';
        const table=comparison?(await import('../services/cloud-save-comparison')).saveComparisonCards(comparison,snapshot.locale,t):undefined;
        if(signal?.aborted)return 'cancel';
        const conflict = kind === 'conflict' && (context === 'launch' || comparison?.relation === 'diverged' || comparison?.relation === 'unknown');
        const choice=await decisions.askDecision({variant:'save-comparison',title:t(conflict?'cloudSave.versionConflict':'cloudSave.chooseVersion'),
          message:reviewLanguage ? t('cloudSave.reviewLanguage', {language: t(reviewLanguage === 'ja' ? 'gameLanguage.ja' : 'gameLanguage.zhHans')}) :
            kind==='claim'?t('cloudSave.claimLocal'):undefined,
          comparison:table,
          confirmText:t(kind==='claim'?'cloudSave.replaceCloud':context==='launch'?'cloudSave.startCloud':'cloudSave.replaceBrowser'),
          ...(kind==='conflict'?{secondaryText:t(context==='launch'?'cloudSave.startBrowserSync':'cloudSave.replaceCloud')}:{}),
          cancelText:t(context==='launch'?'cloudSave.playBrowserOnly':'action.cancel')},signal);
        return choice==='cancel'?'cancel':kind==='conflict'&&choice==='confirm'?'cloud':'local';
      }});
    publish({});
  }).catch(()=>{feedback.toast(t('cloudSave.syncUnavailable'));}):Promise.resolve();
  return {
    spectatorPlayback,
    async controlSpectator(action: SpectatorPlaybackAction, frame?: number, run?: string) {
      const owner = requiredRuntime(), current = owner.getSnapshot();
      if (!current.launched || !current.spectator || current.game === 'th09') return;
      const state = spectatorPlayback.getSnapshot();
      if (run !== undefined && run !== state?.run) return;
      const command = spectatorPlaybackCommand(state, action, frame);
      if (command) await owner.send('spectator-playback', command);
    },
    room, titleNetwork, calibration, networkDiagnostics, appShell: appShellOwner, baseUrl, storage, mobile, metadata, settingsContext, acquisition, directory, gameData, transfer, startupError, startup, settings, gamepad, keyboardPreferences, th19Keyboard, th075Keyboard, th075Gamepad, th19Gamepad, th09LocalInput, touchLayout, preferences, feedback, decisions, nativeTouch, settingsActions,
    readLocalSaves, downloads, installation, installPreview, get cloudSync(){return cloudSync;},
    localFiles(product:ProductId,action:'list'|'download'|'import'|'delete',path?:string) {
      if(!files)throw Error('File service is not attached');return files.manage(product,action,path);
    },
    requestInstallation(job: GameDownload) {
      recoveryInstallation = null;
      const failure = 'error' in job;
      publish({installationJob: failure ? job : {...job}, installationReason: failure ? errorText(job.error, t) : ''});
    },
    completeInstallation(job: GameDownload, plan: GameInstallPlan) {
      if (roomInstallation?.request === job && snapshot.installationJob === job) {
        roomInstallation.imported = true;
        return true;
      }
      if (snapshot.installationJob === job && 'error' in job && installationReady(job,plan) &&
          downloads.resolveFailure(job)) publish({installationReason: ''});
      if(recoveryInstallation?.request!==job)return false;
      const completion=recoveryInstallation.complete;recoveryInstallation=null;completion();return true;
    },
    isRoomInstallation(job: GameDownload) {return roomInstallation?.request === job;},
    reportInstallationProgress(job: GameDownload, progress: PreparationProgress | null) {
      if (roomInstallation?.request !== job || roomInstallation.signal.aborted) return;
      roomInstallation.report?.(progress?roomResourceProgress(progress):
        {status:'preparing',stage:'package',percent:null,error:'',title:t('room.preparingResources')});
    },
    skipRoomInstallation(job: GameDownload) {
      if (roomInstallation?.request.game === job.game && roomInstallation.request.version === job.version)
        roomOptionalDownloadSkip.add(roomInstallation.signal);
      return downloads.releaseForLaunch(job.game, job.version);
    },
    enqueueInstallation(request: GameDownload, selection: Pick<GameDownload, 'music' | 'languages'>) {
      const job = {...request, ...selection};
      const queue = downloads.getSnapshot();
      const existing = [queue.active, ...queue.pending].find(candidate => candidate?.game === job.game);
      if (existing) return existing.version === job.version;
      const owner = roomInstallation?.request === request ? roomInstallation : null;
      if (owner) owner.download = job;
      return downloads.enqueue(job);
    },
    dismissInstallation(job: GameDownload) {if (snapshot.installationJob === job) {if(recoveryInstallation?.request===job){recoveryInstallation=null;gameData.dismissImport();}publish({installationJob:null,installationReason:'',installationCompleted:null});}},
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};}, getSnapshot: () => snapshot,
    initialize, attachFrame, requestRuntimeClose, requestReplayManagerClose, launch, openReplayViewer, switchReplayProduct, exitRoomPlayerFullscreen,
    restoreRoomFromUrl,
    reloadRoomResources,
    restoreRoomSettings() {
      const baseline = roomSettingsBaseline;
      if (!baseline || room.service.getSnapshot().epoch !== baseline.epoch) return;
      settings.restoreRoomSettings(baseline.settings);
      roomSettingsBaseline = null;
      publish({roomReloadPending: false});
      void metadata.refreshInstalled(baseline.settings.gameId);
      room.service.resumeAfterSettingsReload(true);
    },
    requestRoomLeave: () => {void leaveRoom();},
    leaveRoom: () => leaveRoom(true),
    async copyRoomCode(code: string) {feedback.toast(await ports.copyText(code) ? t('status.roomCodeCopied') : t('status.roomCode', {code}));},
    bindNavigation(value: BrowserNavigationPorts) {
      if(singleLaunch && !snapshot.playerOpen && (value.productId !== singleLaunch.product || !value.hasSelection || value.context === 'lobby'))
        singleLaunch.controller.abort(new RuntimeSessionSupersededError());
      navigation = value;
      if (departingRoomCode && roomCodeFromUrl(value.routeUrl ?? window.location.href) !== departingRoomCode) {
        departingRoomCode = null;
        appShellOwner.notifyActivityChanged();
      }
      if (pendingHostSelection) {value.applyHostSelection(pendingHostSelection); pendingHostSelection = null;}
      return () => {if (navigation === value) navigation = null;};
    },
    // The directory can offer MP settings before a hosted MP Runtime exists.
    // Acquisition/launch retains its own resource gate, including local import.
    productAvailable: (product: ProductId) => metadata.getSnapshot().products.includes(product) ||
      isMultiplayerProductId(product) && directory.getSnapshot().products.includes(product),
    reportProductSelection(product: ProductId, changed: boolean) {
      const title = PRODUCT_GAMES[gameIdForProduct(product)].title;
      feedback.translatedStatus(() => t(changed ? 'status.switchedProduct' : 'status.selectedProduct', {product: title}));
    },
    selectRouteProduct(product: ProductId, context?: SurfaceContext) {
      if(singleLaunch && product !== singleLaunch.product)singleLaunch.controller.abort(new RuntimeSessionSupersededError());
      if (settings.getSnapshot()?.context.productId !== product || context === 'lobby') settings.hydrate(settingsContext(product, snapshot.locale), {resetDisclosure: context === 'lobby'});
    },
    settleRoomReturnPresentation(surface: Surface, product: ProductId | null) {
      if (!pendingRoomReturnProduct || surface === 'room' || surface === 'touch') return;
      const expected = pendingRoomReturnProduct; pendingRoomReturnProduct = null;
      if (surface !== 'options' || product !== expected) return;
      document.getElementById('libraryBack')?.focus({preventScroll: true});
      window.scrollTo({top: 0, left: 0, behavior: 'instant'});
      feedback.translatedStatus(() => t('status.roomLeft'));
    },
    getActiveSettings: () => activeSettings, touchFireState,
    getPlayerMode: () => classifyPlayerMode({replay: snapshot.replayViewer,
      spectator: snapshot.spectatorViewer || snapshot.runtime?.spectator === true || room.service.getSnapshot().spectatorRequested,
      multiplayer: (activeSettings ?? settings.getSnapshot())?.multiplayer}),
    openTouchHelp: () => publish({touchHelpOpen: true}),
    closeTouchHelp() {publish({touchHelpOpen: false}); if (document.activeElement !== frame) frame?.focus({preventScroll: true});},
    bindPlayerRelayout(value: () => Promise<boolean>) {playerRelayout = value; return () => {if (playerRelayout === value) playerRelayout = null;};},
    async switchPlayerOrientation(orientation: TouchLayoutOrientation) {
      if (!runtime?.getSnapshot().launched || playerOrientationPending || !nativeTouch.canSwitchOrientation()) return;
      playerOrientationPending = true;
      try {await nativeTouch.switchOrientation(orientation); if (!disposed) {feedback.toast(t('touch.orientationRequested', {orientation: t(orientation === 'landscape' ? 'touch.landscape' : 'touch.portrait')})); await playerRelayout?.();}}
      catch {if (!disposed) feedback.toast(t('touch.orientationFailed'));}
      finally {playerOrientationPending = false; publish({});}
    },
    isPlayerFullscreen: () => nativeTouch.isFullscreen() || isRoomViewportFullscreen(),
    async togglePlayerFullscreen() {
      const roomPlayer = !!roomSession?.service.getSnapshot().room && !snapshot.replayViewer && !replays?.getSnapshot().open && !snapshot.th09NetworkOverlayOpen;
      if (nativeTouch.isFullscreen() || (roomPlayer && isRoomViewportFullscreen())) {
        await exitRoomPlayerFullscreen();
        navigation?.closeRoomFullscreen?.();
        return;
      }
      const target = document.querySelector<HTMLElement>('#player.replay-workspace #gameViewport') ?? document.querySelector<HTMLElement>('#player');
      if (!target) return;
      const orientation = playbackOrientation();
      try {
        if (roomPlayer) await enterRoomPlayerFullscreen(target, orientation);
        else await nativeTouch.enterFullscreen(target, orientation);
        if (orientation) publish({});
      } catch (error) {feedback.playerStatus(t('fullscreen.switchFailed', {reason: errorText(error)}));}
    },
    getRuntime: () => runtime, getReplays: () => replays, getGameplayNetwork: () => gameplayNetwork,
    async chooseReplayFile(product: ProductId) {const file = await ports.pickFile(replayImportAcceptFor(product)); if (file) await importReplayFile(file, product);},
    accessMatchReplay,
    async warnDiscouragedBrowser(isCurrent: () => boolean = () => true): Promise<boolean> {
      let dismissed = false; try {dismissed = storage?.getItem('browser-warning-dismissed') === '1';} catch {}
      if (dismissed || !discouragedBrowserId(window.navigator.userAgent)) return !disposed && isCurrent();
      const choice = await decisions.askDecision({title: t('browserWarning.title'), message: t('browserWarning.message'),
        secondaryText: t('action.viewFaq'), confirmText: t('action.continueVisit'), hideCancel: true, variant: 'browser-warning'});
      if (disposed || !isCurrent()) return false;
      try {storage?.setItem('browser-warning-dismissed', '1');} catch {}
      if (choice === 'secondary') {window.location.href = new URL('faq.html', baseUrl).href; return false;}
      return true;
    },
    importFile: (kind: ImportFileKind, file: File, product: ProductId) => kind === 'replay' ? importReplayFile(file, product) :
      activity(async () => {if (!files) throw new Error('File service is not attached'); await files.importFile(kind, file, product);}),
    setLocale(locale: UiLocale) {saveUiLocalePreference(document, storage, new URL(baseUrl), locale); requiredNavigation().setLocaleAddress(locale); if (!runtime?.getSnapshot().launched) settings.restoreLocalePreferences(settingsContext(settings.getSnapshot()!.context.productId, locale)); publish({locale}); feedback.refreshLocale(); externalMidi.refreshLocale(t); document.documentElement.lang = locale; document.documentElement.dataset.uiLocale = locale; window.dispatchEvent(new CustomEvent('eagler-ui-locale-change', {detail: {locale}})); appShellOwner.refreshLocale(); gameplayNetwork?.refresh(); const canonical = document.querySelector<HTMLLinkElement>('link[rel=canonical]'); if (canonical) canonical.href = new URL(localeHome(locale), canonical.href).href;},
    reportError,
    async dispose() {
      window.removeEventListener('pagehide', directory.cancelDisconnectedLeave);
      playbackWakeLock.dispose();
      singleLaunch?.controller.abort(new RuntimeSessionSupersededError());
      unsubscribeInstallTransfer(); downloads.dispose();
      acquisition.cancelOriginalImports();
      cloudSync?.dispose();
      releaseLocalPlay();
      unbindPixelPerfectDisplay?.();
      if (disposed) return; disposed = true; if (telemetryTimer !== null) window.clearInterval(telemetryTimer); launchAbort?.abort(); for (const type of playerGestureTypes) document.removeEventListener(type, preventPlayerBrowserGesture, true); primaryTouchPointer.removeEventListener('change', syncTouchSettingsOrder); activityObserver.disconnect(); unsubscribeGameProfile(); unsubscribeTouchActivity(); unsubscribeAppShell(); metadataRetry.dispose(); localPackageMaintenance.dispose(); appShellOwner.dispose(); document.body.classList.remove('app-shell-activation-pending'); unsubscribeRoom(); room.dispose(); networkDiagnostics.dispose(); metadata.dispose(); directory.dispose(); startup.dispose(); unsubscribeMetadata(); unbindPreferences();
      document.removeEventListener('fullscreenchange', fullscreenChanged); document.removeEventListener('webkitfullscreenchange', fullscreenChanged); unsubscribeTitle(); titleNetwork.dispose(); calibration.dispose(); gameData.dispose(); transfer.dispose(); startupError.dispose(); if (crashWindow.__eaglerCrashReportHostV1 === crashReportHost) delete crashWindow.__eaglerCrashReportHostV1; gameUpdates?.dispose(); decisions.dispose(); feedback.dispose(); replays?.dispose(); unsubscribeRuntime?.(); gameplayNetwork?.dispose(); midi?.dispose(); externalMidi.dispose();
      await nativeTouch.dispose();
      if (runtime && frame?.isConnected === false) runtime.disposeDetachedFrame();
      listeners.clear();
    },
  };
}
export type BrowserSession = ReturnType<typeof createBrowserSession>;
