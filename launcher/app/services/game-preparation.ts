import {isReplayFilePath} from '../../src/launcher/replay-files.mts';
import {saveDirectoryLanguage} from '../../src/launcher/replay-storage-policy.mts';
import {PRODUCT_GAMES, gameIdForProduct, isMultiplayerProductId, languagePriority, productFeatureAvailable,
  type ProductId} from '../../src/contracts/product-catalog.mts';
import type {SiteManifest} from '../../src/contracts/site-manifest.mts';
import {originalResourcesRequireImport} from '../../src/contracts/resource-mode.mts';
import type {InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import type {RuntimeConfigureOptions} from '../../src/contracts/runtime-protocol.mts';
import {buildLanguageCatalog, selectLanguageEntry, thpracLocaleForLanguage} from '../../src/launcher/language-catalog.mts';
import {resolveEffectiveMusicMode} from '../../src/launcher/music-availability.mts';
import type {MusicMode} from '../../src/launcher/game-preferences.mts';
import type {MultiplayerRuntimeOptions} from '../../src/launcher/multiplayer-runtime-options.mts';
import type {TouchLayout} from '../../src/launcher/touch-layout-model.mts';
import type {Translate} from '../i18n';
import type {SettingsSnapshot} from '../models/game-settings';
import {linkAbortSignals} from './abort-signals';
import {errorText} from './error-text';
import {prepareLanguagePack, type PreparedLanguagePack} from './language-pack';
import {checkPreparationAbort, preparationErrorText, type AcquisitionRequest, type PackageAcquisition,
  type PackageAcquisitionResult, type PreparationProgress} from './package-acquisition';
import {deferredOggSources, declareHostedOgg, ensureOggStartup, ensurePC98Disks, ensureRequiredSharedResources, musicTransport, musicModeLabel, oggMusic, packageResourceIds, remoteMusicResources,
  remoteRuntimeResources, sharedResources} from './game-resources';
import {startPreparedGameBackground} from './game-preparation-background';
import {oggStartup, requiresCompleteOgg, runtimeOggFileIds, usesOnDemandOgg} from './game-music-selection';
import {TH128_INSTALLED_LANGUAGE, th128InstalledConfigure, th128LanguageAvailable} from '../../src/launcher/th128-installed-config.mts';
import {prepareTh128CloudLanguage} from './th128-cloud-language';
import {selectTh128Edition, th128MountedLanguage} from '../../src/launcher/th128-managed-package.mts';
import type {RuntimePlan, RuntimeService, RuntimeSnapshot} from './runtime';

// TH10 mounts separate Japanese and Simplified Chinese saves, even when
// the underlying game DATA is identical. A translation failure must not
// silently change which files a launch can read or replace.
export function requiresSaveLanguagePack(settings: SettingsSnapshot) {
  return settings.gameId === 'th10' && settings.language === 'lang_zh-hans';
}
export class SaveLanguagePackError extends Error {}

export type MultiplayerPreparation =
  | {kind: 'room'; options: MultiplayerRuntimeOptions; agreedGeneration?: string}
  | {kind: 'replay'}
  | {kind: 'room-preload'; runtimeGeneration?: string; agreedGeneration?: string}
  | {kind: 'preflight'};
export interface FilePreparationInput {
  productId: ProductId;
  settings: SettingsSnapshot;
  acquisition: PackageAcquisition;
  baseUrl: string;
  translate: Translate;
  signal?: AbortSignal;
  onAcquisitionActivity?(active: boolean): void;
  onProgress?(progress: PreparationProgress): void;
  /** Identity is resolved; native navigation has not started. The host starts
   * main's DATA fallback timers only for the null-generation direct plan. */
  onRuntimePlan?(plan: Readonly<RuntimePlan>): void;
}
export interface GamePreparationInput extends FilePreparationInput {
  replayPath?: string;
  replayWorkspace?: boolean;
  /** Click-time Launcher controls. Root owns gameplay, input and navigation. */
  touchLayout: TouchLayout | null;
  updateSignal?: AbortSignal;
  onUpdateActivity?(active: boolean): void;
  optionalDownloadSignal?: AbortSignal;
  onMusicDownloadActivity?(active: boolean): void;
  onLanguageDownloadActivity?(active: boolean): void;
  decideUpdate?: AcquisitionRequest['decideUpdate'];
  onWarning?(message: string): void;
  onUpdateReady?(epoch: number): void;
  onStatus?(message: string): void;
  /** Console diagnostics only. Main's current-session visible warnings use onWarning. */
  onBackgroundError?(error: unknown, message?: string): void;
  /** Main hides the transient transfer before optional-language/native-OGG fallback. */
  onTransferHide?(): void;
  /** The original local-partial failure hides transfer and displays its toast. */
  onLocalMusicFailure?(error: unknown): void;
  /** The one document-lived MIDI owner prepares built-in and selected external
   * output for MIDI AND OGG, exactly as main's prepareMidi does. */
  prepareMidi(music: MusicMode): Promise<void>;
  multiplayer?: MultiplayerPreparation;
  debugHarness?: string;
  language?: Pick<Parameters<typeof prepareLanguagePack>[0], 'caches' | 'storage' | 'dependencies'>;
}
export interface PreparedGamePlan {
  plan: RuntimePlan;
  language: string;
  music: MusicMode;
}
export interface PreparedGame extends PreparedGamePlan {
  runtimeSnapshot: RuntimeSnapshot;
  /** Call after this exact Runtime presents its room title or launches.
   * Repeated calls share one task. A completed in-flight download may persist
   * after close, but can never attach to a replacement Runtime. */
  startBackground(): Promise<void>;
}

function requestFor(input: FilePreparationInput, withUpdate: boolean): AcquisitionRequest {
  if (input.settings.context.productId !== input.productId || input.settings.gameId !== gameIdForProduct(input.productId)) throw new Error('Settings product changed before preparation');
  const game = input as GamePreparationInput;
  return {productId: input.productId, gameVersion: input.settings.gameVersion, music: input.settings.music, language: input.settings.language,
    replay: game.replayWorkspace === true || game.replayPath !== undefined,
    updateBeforePrepare: game.multiplayer?.kind === 'room-preload',
    signal: input.signal, onProgress: input.onProgress, onAcquisitionActivity: input.onAcquisitionActivity,
    ...(withUpdate ? {updateSignal: game.updateSignal, onUpdateActivity: game.onUpdateActivity, decideUpdate: game.decideUpdate, onWarning: game.onWarning} : {})};
}
function identityPlan(input: FilePreparationInput, acquired: PackageAcquisitionResult): RuntimePlan {
  const game = gameIdForProduct(input.productId), product = PRODUCT_GAMES[game];
  const runtimeVariant = isMultiplayerProductId(input.productId) ? 'multiplayer' : 'normal';
  const host = input.acquisition.getMetadata().siteManifest;
  if (acquired.kind === 'direct-preload') return {game, runtimeVariant, generation: null,
    directPreloadHost: acquired.host, entry: acquired.entry, publishedRuntime: false, configure: {music: 'none'}};
  const hosted = host?.games[game];
  if (host && !hosted) throw new Error(input.translate('runtime.hostManifestMissingGame', {game}));
  const entry = runtimeVariant === 'normal' ? hosted?.runtime ?? product.runtime
    : hosted ? hosted.multiplayerRuntime : 'multiplayerRuntime' in product ? product.multiplayerRuntime : undefined;
  if (!entry) throw new Error(input.translate('runtime.multiplayerRuntimeMissing', {game: game}));
  const publishedRuntime = !!host?.shared.runtimeManifest;
  return {game, runtimeVariant, generation: acquired.generation, entry, publishedRuntime,
    ...(game === 'th075' ? {th075ResourcesRemote:!!host&&!originalResourcesRequireImport(host,game)} : {}),
    // A versioned TH128 MP entry still needs the Host that authorizes it.
    ...(!host ? {localCatalogRuntime: true} : !publishedRuntime || input.productId === 'th128mp' ? {runtimeHost: host} : {}),
    configure: {music: 'none'}};
}
async function mountCloudLanguage(input: FilePreparationInput, plan: RuntimePlan) {
  if (plan.game !== 'th128') return;
  const packs = input.acquisition.getMetadata().siteManifest?.games.th128?.th128LanguagePacks;
  if (!packs) return;
  const multiplayer = plan.runtimeVariant === 'multiplayer';
  const mounted = th128MountedLanguage(plan.generation);
  if (multiplayer ? !packs.multiplayer : mounted === input.settings.language) return;
  plan.th128CloudLanguage = await prepareTh128CloudLanguage({
    packs, multiplayer, language: input.settings.language,
    baseUrl: input.baseUrl, fetchImpl: input.acquisition.getPackageFetch('th128'),
    signal: input.signal, translate: input.translate, onProgress: input.onProgress,
    onFallback: (input as GamePreparationInput).onWarning,
  });
}
async function initialGamePlan(input: GamePreparationInput, acquired: PackageAcquisitionResult): Promise<RuntimePlan> {
  const plan = identityPlan(input, acquired);
  // Required base files belong to the DATA identity. Complete a legacy font
  // upgrade before the Runtime pins that descriptor; ready may only add optional files.
  plan.generation = await ensureRequiredSharedResources(plan.generation, input.acquisition, input.signal);
  if (plan.game === 'th128' && plan.generation) {
    plan.generation = selectTh128Edition(plan.generation, plan.runtimeVariant === 'multiplayer' ? 'lang_zh-hans' : input.settings.language);
  }
  await mountCloudLanguage(input, plan);
  // A DATA-only import has no soundtrack declaration yet. Pin the declaration
  // before loading Runtime so the startup pair and later tracks share one identity.
  if (plan.generation && input.acquisition.baseUrl && input.settings.context.musicAvailability.audio && oggMusic(input.settings.musicPreference)
      && !runtimeOggFileIds(plan.generation.descriptor, input.productId).length) {
    try {
      const linked = linkAbortSignals(input.signal, input.optionalDownloadSignal);
      try {
        input.onMusicDownloadActivity?.(true);
        plan.generation = await declareHostedOgg(plan.generation, input.acquisition, input.translate, linked.signal,
          input.acquisition.getPackageFetch(plan.game));
      } finally {linked.dispose(); input.onMusicDownloadActivity?.(false);}
    } catch (error) {
      checkPreparationAbort(input.signal);
      if (!input.optionalDownloadSignal?.aborted) input.onWarning?.(input.translate('music.initialOggFailed', {reason: preparationErrorText(error)}));
    }
  }
  checkPreparationAbort(input.signal);
  return plan;
}
function effectiveMusic(input: GamePreparationInput, generation: InstalledPackageGeneration | null, host: SiteManifest | null) {
  const {settings, acquisition} = input, hosted = host?.games[settings.gameId];
  const policy = PRODUCT_GAMES[settings.gameId].musicRuntime;
  const metadata = acquisition.getMetadata();
  return resolveEffectiveMusicMode({audio: settings.context.musicAvailability.audio,
    musicSources: 'sources' in policy ? policy.sources : [],
    embeddedOgg: settings.context.musicAvailability.embeddedOgg,
    midiAvailable: PRODUCT_GAMES[settings.gameId].musicCapabilities.midi && hosted?.music.midi.supported !== false,
    importServer: originalResourcesRequireImport(host, settings.gameId), remoteOggAdvertised: !!hosted?.music.ogg,
    remoteRevision: metadata.releaseCatalog?.games[settings.gameId]?.revision ?? null,
    installed: generation ? {revision: generation.descriptor.revision, oggFileIds: runtimeOggFileIds(generation.descriptor, input.productId), files: generation.files} : null,
    requested: settings.musicPreference, explicit: settings.musicPreferenceExplicit});
}
export function roomReplayOptions(productId: ProductId, locale: string): Pick<RuntimeConfigureOptions, 'roomReplayLocale'> {
  return productId === 'th15mp' || productId === 'th17mp' ? {roomReplayLocale: locale} : {};
}

/** Original app 4163–4198. Room timing is supplied by the validated room owner,
 * never recomputed, filled with guesses, or inferred from a Replay. */
export function gameRuntimeOptions(input: GamePreparationInput, language: string, music: MusicMode, host: SiteManifest | null): RuntimeConfigureOptions {
  const {settings, multiplayer} = input, {gameId: game, options} = settings, product = PRODUCT_GAMES[game];
  const isMultiplayer = isMultiplayerProductId(input.productId), features = host?.games[game]?.features;
  if (input.replayPath !== undefined && (game !== 'th09' || !isReplayFilePath(input.replayPath))) throw new Error('Invalid direct Replay selection');
  if (isMultiplayer && !multiplayer) throw new Error('Multiplayer launch requires a room, Replay or game-check intent');
  if (!isMultiplayer && multiplayer) throw new Error('A single-player Runtime cannot use multiplayer launch options');
  return {limitPresentationTo60: !product.support.highRefreshRate || options.frameLimit60Enabled,
    ...(game === 'th03' && isMultiplayer ? {th03RapidFire: options.th03RapidFire} : {}),
    ...(game === 'th03' ? {th03ReducedFlash:options.th03ReducedFlash} : {}),
    ...(game === 'th03' && isMultiplayer ? {th03PauseLocale: settings.context.uiLocale} : {}),
    touchEnabled: options.touchEnabled, touchMovementMode: options.touchMovementMode, touchSensitivity: options.touchSensitivity,
    touchFocusMode: options.touchFocusMode, doubleTapBombEnabled: options.doubleTapBombEnabled,
    ...(game !== 'th128' ? {alwaysHitbox: options.alwaysHitbox} : {}),
    oggDecodeMode: music === 'ogg-full' ? 'full' : 'stream',
    ...('sources' in product.musicRuntime ? {musicSource: (game === 'th03' ? settings.musicPreference === 'ogg-akyu' : music === 'ogg-akyu') ? 'akyu' as const : 'original' as const} : {}),
    ...(!isMultiplayer && productFeatureAvailable(game, 'thprac', features)
      ? {thpracEnabled: options.thpracEnabled, thpracLocale: game === 'thsss' ? 'zh-CN' : thpracLocaleForLanguage(language)} : {}),
    ...(game === 'th03' ? {focusHitboxEnabled: options.th03FocusPointEnabled} : productFeatureAvailable(game, 'focusHitbox', features) ? {focusHitboxEnabled: options.focusHitboxEnabled} : {}),
    ...('display' in product && product.display.faithBar ? {faithBarEnabled: options.faithBarEnabled} : {}),
    ...(game === 'th05' && isMultiplayer ? {th05MultiplayerDisplay: options.th05MultiplayerDisplay} : {}),
      ...(game === 'th128' && language !== 'lang_en' && !isMultiplayer && productFeatureAvailable(game, 'thprac', features)
        ? {thpracLocale: settings.context.uiLocale} : {}),
    ...('renderScales' in product && options.renderScale != null ? {renderScale: options.renderScale} : {}),
    ...(input.productId === 'th075mp' && options.th075NativeResolution ? {renderScale: 1 as const} : {}),
    ...(isMultiplayer ? {multiplayerLocalPlayerVisibility: options.multiplayerLocalPlayerVisibility,
      ...(multiplayer?.kind === 'replay' ? {replayViewer: true} : {}),
      ...(multiplayer?.kind === 'preflight' && 'multiplayer' in product && 'preflightWithoutRoom' in product.multiplayer ? {multiplayerPreflight: true} : {}),
      ...(multiplayer?.kind === 'room' ? multiplayer.options : {})} : {}),
    ...roomReplayOptions(input.productId, settings.context.uiLocale),
    ...(input.replayWorkspace ? {replayViewer: true, touchEnabled: false, ...(game === 'th09' ? {thpracEnabled: false} : {})} : {}),
    ...(input.replayPath !== undefined ? {replayPath: input.replayPath} : {}),
    ...(input.debugHarness ? {debugHarness: input.debugHarness} : {})};
}
async function finishPlan(input: GamePreparationInput, initial: RuntimePlan, guard: () => void): Promise<PreparedGamePlan> {
  const {settings, acquisition, translate: t} = input, metadata = acquisition.getMetadata(), host = metadata.siteManifest;
  let generation = initial.generation, language = settings.language;
  const launcherControls = () => ({restartButtonEnabled: settings.options.restartButtonEnabled,
    thpracTouchControlsEnabled: settings.options.thpracTouchControlsEnabled, magnifierEnabled: settings.options.magnifierEnabled,
    touchControlOpacity: settings.options.touchControlOpacity, touchLayout: input.touchLayout ? structuredClone(input.touchLayout) : null});
  let music = effectiveMusic(input, generation, host);
  const catalog = input.productId === 'th03mp' ? settings.context.languages : buildLanguageCatalog({languageOptions: host?.games[settings.gameId]?.languageOptions,
    legacyLanguages: host?.games[settings.gameId]?.languages, offlineEntries: settings.context.languages,
    generation, translate: t, priority: languagePriority});
  const entry = selectLanguageEntry(catalog, language);
  let runtimePack: PreparedLanguagePack = null;
  const optional = linkAbortSignals(input.signal, input.optionalDownloadSignal);
  try {
    // This adapter reads its prepared index from the base mount. Music still
    // follows the shared startup barrier and background resource owner below.
    if (initial.game !== 'th128') {
      runtimePack = await prepareLanguagePack({game: settings.gameId, entry, baseUrl: input.baseUrl,
        signal: optional.signal, translate: t, fetchImpl: acquisition.fetchImpl, onProgress: input.onProgress,
        onLanguageDownloadActivity: input.onLanguageDownloadActivity, network: acquisition.languageNetwork, ...input.language});
      if (requiresSaveLanguagePack(settings) && runtimePack?.language !== language)
        throw new Error(t('language.localMissing'));
    }
  } catch (error) {
    guard();
    if (!input.optionalDownloadSignal?.aborted && error instanceof Error && error.name === 'AbortError') throw error;
    input.onTransferHide?.();
    if (requiresSaveLanguagePack(settings)) {
      const reason = input.optionalDownloadSignal?.aborted ? t('runtime.downloadCancelled') : errorText(error, t);
      throw new SaveLanguagePackError(t('language.separateSaves', {reason}), {cause: error});
    }
    language = 'ja';
    if (!input.optionalDownloadSignal?.aborted) input.onWarning?.(t('language.launchFallback', {language: entry?.title || entry?.id || t('language.fallbackName'), reason: preparationErrorText(error)}));
  } finally {optional.dispose();}
  guard();
  generation = await ensurePC98Disks(generation, acquisition, language, isMultiplayerProductId(input.productId), input.signal,
    input.replayWorkspace === true || input.replayPath !== undefined);
  guard();
  const musicPolicy=PRODUCT_GAMES[input.settings.gameId].musicRuntime;
  const onDemandOgg = 'onDemandOgg' in musicPolicy && musicPolicy.onDemandOgg;
  // Imported DATA has an independent revision. Its hosted soundtrack is
  // validated by target/hash at acquisition instead of the DATA catalog revision.
  if (generation && settings.context.musicAvailability.audio && oggMusic(settings.musicPreference)
      && runtimeOggFileIds(generation.descriptor, input.productId).length) {
    const original = acquisition.getOriginalMusicTask?.(generation.game)?.getSnapshot();
    const converting = original && !original.done && original.generation?.descriptor.revision === generation.descriptor.revision;
    if (converting || acquisition.baseUrl && !originalResourcesRequireImport(host, settings.gameId)
        && (await acquisition.readCurrent(generation.game, {gameVersion: settings.gameVersion})).installation?.source === 'local')
      music = settings.musicPreference;
  }
  const completeOgg = requiresCompleteOgg(settings.gameId, {
    music, productId: input.productId,
    room: input.multiplayer?.kind === 'room',
    spectator: input.multiplayer?.kind === 'room' && input.multiplayer.options.netplaySpectator === true,
    replay: input.replayPath !== undefined || input.replayWorkspace === true,
  });
  if (input.optionalDownloadSignal?.aborted) music = 'none';
  const demandMusic = onDemandOgg || usesOnDemandOgg(generation,input.productId);
  if (!demandMusic) ({generation, music} = await ensureOggStartup({generation, productId: input.productId, music, acquisition, signal: input.signal,
    completeSet: completeOgg,
    downloadSignal: input.optionalDownloadSignal, onMusicDownloadActivity: input.onMusicDownloadActivity,
    translate: t, onProgress: input.onProgress, onWarning: input.onWarning}));
  guard();
  if (input.optionalDownloadSignal?.aborted) music = 'none';
  if (music !== 'none' && PRODUCT_GAMES[settings.gameId].musicCapabilities.midi) await input.prepareMidi(music);
  guard();
  const useOptionalAlbum = !('embeddedOgg' in musicPolicy && musicPolicy.embeddedOgg === true) || music === 'ogg-akyu';
  const ids = !demandMusic && generation && oggMusic(music) && useOptionalAlbum ? runtimeOggFileIds(generation.descriptor, input.productId).filter(id => !!generation!.files[id]?.objectId) : [];
  const options = gameRuntimeOptions(input, language, music, host);
  const th128 = initial.game === 'th128' ? th128InstalledConfigure(language, music,
    gameRuntimeOptions(input, th128LanguageAvailable(language) ? TH128_INSTALLED_LANGUAGE : language, music, host),
    initial.th128CloudLanguage?.id ?? th128MountedLanguage(generation)) : null;
  if (th128) {
    if (th128.languageFallback && !initial.th128CloudLanguage) input.onWarning?.(t('language.launchFallback',
      {language, reason: th128.language === 'lang_en' ? 'English' : th128.language === 'ja' ? '日本語' : '简体中文'}));
    language = th128.language; music = th128.music;
  }
  const shared = await sharedResources({game: settings.gameId, generation, host, language,
    thprac: settings.options.thpracEnabled, baseUrl: input.baseUrl, translate: t, acquisition, signal: input.signal});
  const plan: RuntimePlan = {...initial, ...(generation && generation !== initial.generation ? {resourceGeneration: generation} : {}),
    ...(onDemandOgg?{deferredOgg:deferredOggSources(settings.gameId,input.productId,generation,host,metadata.releaseCatalog,acquisition.catalogUrl,input.baseUrl,t)}:{}),
    configure: th128?.configure ?? {language, music: musicTransport(music), resources: demandMusic || ids.length ? [] : remoteMusicResources(settings.gameId, music, host, input.baseUrl, t, input.productId),
      runtimeResources: remoteRuntimeResources(generation, host, metadata.releaseCatalog, acquisition.catalogUrl, t), runtimePack, sharedResources: shared, options},
    ...(generation ? {resourceFileIds: packageResourceIds(generation)} : {}),
    ...(ids.length ? {localOgg: {fileIds: oggStartup(generation!, {productId: input.productId, completeSet: completeOgg, music}).fileIds, fallbackToMidi: PRODUCT_GAMES[settings.gameId].musicCapabilities?.midi === true}} : {}),
    launcherControls: launcherControls()};
  const resource = runtimePack ? `${entry?.title || entry?.id || t('language.fallbackName')} ${t('settings.language')}`
    : `${musicModeLabel(music, t)} ${t('settings.music')}`;
  input.onStatus?.(t('runtime.preparingResources', {resource}));
  return {plan, language, music};
}
/** File operations stop at native ready. No update prompt, optional content,
 * configure command, gameplay or MIDI setup is performed. */
export async function prepareFilePlan(input: FilePreparationInput): Promise<RuntimePlan> {
  const acquired = await input.acquisition.acquire(requestFor(input, false)); checkPreparationAbort(input.signal);
  const plan = {...identityPlan(input, acquired), fileOnly: true};
  if (saveDirectoryLanguage(input.productId, input.settings.language)) plan.configure.language = input.settings.language;
  await mountCloudLanguage(input, plan);
  input.onRuntimePlan?.(structuredClone(plan)); checkPreparationAbort(input.signal); return plan;
}
/** In-game TH09 room entry keeps the paused title engine alive. Warm its next
 * multiplayer resources without navigating or writing into that native epoch. */
export async function prepareRoomResourcePlan(input: GamePreparationInput): Promise<PreparedGamePlan> {
  if (input.multiplayer?.kind !== 'room-preload') throw new Error('Room resource preparation requires a room-entry intent');
  const acquired = await input.acquisition.acquire(requestFor(input, true));
  const guard = () => checkPreparationAbort(input.signal);
  const plan = identityPlan(input, acquired);
  if (plan.game === 'th128') plan.generation = await ensureRequiredSharedResources(plan.generation, input.acquisition, input.signal);
  await mountCloudLanguage(input, plan);
  guard(); return finishPlan(input, plan, guard);
}
function applyNativeMusicResult(result: PreparedGamePlan, snapshot: RuntimeSnapshot, input: GamePreparationInput) {
  if (snapshot.musicWarning) {input.onTransferHide?.(); input.onWarning?.(snapshot.musicWarning);}
  if (snapshot.music === 'midi' && result.music !== 'midi') {
    result.music = 'midi'; result.plan = {...result.plan, configure: {...result.plan.configure, music: 'midi'}}; delete result.plan.localOgg;
  }
}
/** Main 1048–1090 uses the same ready→resources→launch chain as Play, but
 * the exclusive game-check owner confirms a frame and retires without sync.
 * Its short-lived snapshot subscription only starts post-ACK optional work;
 * Runtime remains the one native message/input/save owner. */
export async function prepareGameCheck(input: GamePreparationInput & {
  runtime: RuntimeService; signal: AbortSignal; multiplayer: {kind: 'preflight'};
}): Promise<PreparedGamePlan> {
  const acquired = await input.acquisition.acquire(requestFor(input, true)); checkPreparationAbort(input.signal);
  const initial = await initialGamePlan(input, acquired);
  input.onRuntimePlan?.(structuredClone(initial)); checkPreparationAbort(input.signal);
  let prepared: PreparedGamePlan | null = null, epoch: number | null = null, backgroundStarted = false;
  const unsubscribe = input.runtime.subscribe(() => {
    const snapshot = input.runtime.getSnapshot();
    if (backgroundStarted || !prepared || epoch == null || snapshot.epoch !== epoch || !snapshot.launched) return;
    backgroundStarted = true;
    const deferred = acquired?.kind === 'managed' ? acquired.deferredUpdate : null;
    const deferredUpdate = deferred ? {...deferred, generation: prepared.plan.resourceGeneration ?? deferred.generation} : null;
    void startPreparedGameBackground({input, prepared, epoch, deferredUpdate}).catch(error => input.onBackgroundError?.(error));
  });
  try {
    await input.runtime.checkMultiplayer(initial, input.signal, snapshot => {
      if (!prepared) throw new Error('Game check did not complete its native-ready continuation');
      applyNativeMusicResult(prepared, snapshot, input);
    }, async value => {
      epoch = value;
      const guard = () => {checkPreparationAbort(input.signal); if (input.runtime.getSnapshot().epoch !== value) throw new Error(input.translate('runtime.offlineReplaced'));};
      guard(); prepared = await finishPlan(input, initial, guard); guard(); return prepared.plan;
    });
    if (!prepared) throw new Error('Game check did not prepare resources');
    return prepared;
  } finally {unsubscribe();}
}
/** Main app 4114–4288: DATA and native ready first, then optional language,
 * first-two-track OGG barrier, MIDI, configure and local FS writes. Root still
 * owns the actual Launch intent and its first-frame policy. */
export async function prepareGame(input: GamePreparationInput & {runtime: RuntimeService}): Promise<PreparedGame> {
  if (!input.runtime.prepareWithReady) throw new Error('Game preparation requires the native-ready Runtime continuation');
  if (input.multiplayer?.kind === 'preflight') throw new Error('Use the exclusive Runtime game-check owner for preflight');
  const acquired = await input.acquisition.acquire(requestFor(input, true));
  checkPreparationAbort(input.signal);
  const initial = await initialGamePlan(input, acquired);
  const multiplayer = input.multiplayer;
  if (multiplayer?.kind === 'room' || multiplayer?.kind === 'room-preload') {
    const agreed = multiplayer.agreedGeneration !== undefined;
    const ids = multiplayer.kind === 'room'
      ? new URL(multiplayer.options.netplayUrl).searchParams.getAll('runtimeGeneration') : [multiplayer.runtimeGeneration];
    const generation = ids[0];
    if (ids.length > 1 || (agreed && (generation !== multiplayer.agreedGeneration || !generation || !/^[a-f0-9]{64}$/.test(generation))))
      throw new Error(input.translate('multiplayer.runtimeVersionMismatch'));
    initial.multiplayerProgram = agreed ? {generation, agreed: true} : {generation};
  }
  input.onRuntimePlan?.(structuredClone(initial)); checkPreparationAbort(input.signal);
  let prepared: PreparedGamePlan | null = null;
  const runtimeSnapshot = await input.runtime.prepareWithReady(initial, async epoch => {
    const guard = () => {checkPreparationAbort(input.signal); if (input.runtime.getSnapshot().epoch !== epoch) throw new Error(input.translate('runtime.offlineReplaced'));};
    guard(); prepared = await finishPlan(input, initial, guard); guard(); return prepared.plan;
  }, input.signal);
  checkPreparationAbort(input.signal);
  if (!prepared || runtimeSnapshot.epoch == null) throw new Error('Runtime did not complete its native-ready continuation');
  const result = prepared as PreparedGamePlan;
  applyNativeMusicResult(result, runtimeSnapshot, input);
  let background: Promise<void> | null = null;
  return {...result, runtimeSnapshot, startBackground() {
    if (background) return background;
    const snapshot = input.runtime.getSnapshot();
    if (snapshot.epoch !== runtimeSnapshot.epoch || !(snapshot.launched || snapshot.roomPreview)) return Promise.reject(new Error('Present this prepared Runtime before starting background resources'));
    const deferred = acquired?.kind === 'managed' && input.multiplayer?.kind !== 'room' && input.multiplayer?.kind !== 'room-preload' ? acquired.deferredUpdate : null;
    const deferredUpdate = deferred ? {...deferred, generation: result.plan.resourceGeneration ?? deferred.generation} : null;
    background = startPreparedGameBackground({input, prepared: result, epoch: runtimeSnapshot.epoch!, deferredUpdate});
    return background;
  }};
}
