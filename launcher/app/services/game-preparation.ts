import {isReplayFilePath} from '../../src/launcher/replay-files.mts';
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
import {prepareLanguagePack, type PreparedLanguagePack} from './language-pack';
import {checkPreparationAbort, preparationErrorText, type AcquisitionRequest, type PackageAcquisition,
  type PackageAcquisitionResult, type PreparationProgress} from './package-acquisition';
import {declareHostedOgg, ensureOggStartup, ensurePC98Disks, ensureRequiredSharedResources, musicTransport, musicModeLabel, oggMusic, packageResourceIds, remoteMusicResources,
  remoteRuntimeResources, sharedResources} from './game-resources';
import {startPreparedGameBackground} from './game-preparation-background';
import {runtimeOggFileIds} from './game-music-selection';
import {TH128_INSTALLED_LANGUAGE, th128InstalledConfigure, th128InstalledMusic, th128LanguageAvailable} from '../../src/launcher/th128-installed-config.mts';
import {prepareTh128CloudLanguage} from './th128-cloud-language';
import {selectTh128Edition, th128InstalledSoundtrack, th128MountedLanguage} from '../../src/launcher/th128-managed-package.mts';
import type {RuntimePlan, RuntimeService, RuntimeSnapshot} from './runtime';

export type MultiplayerPreparation =
  | {kind: 'room'; options: MultiplayerRuntimeOptions}
  | {kind: 'replay'}
  | {kind: 'room-preload'; runtimeGeneration?: string}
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
  /** Call only after this exact Runtime has launched. Does not delay launch.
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
  if (plan.game === 'th128' && plan.generation && !th128InstalledSoundtrack(plan.generation)) {
    const loaded = await ensureOggStartup({generation:plan.generation, productId:input.productId, music:'ogg-full',
      acquisition:input.acquisition, completeSet:true, signal:input.signal, translate:input.translate, onProgress:input.onProgress});
    plan.generation = loaded.generation;
  }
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
async function th075RoomAssetPlan(input: GamePreparationInput): Promise<RuntimePlan | null> {
  if (input.productId !== 'th075mp' || (input.multiplayer?.kind !== 'room' && input.multiplayer?.kind !== 'room-preload')) return null;
  const host = input.acquisition.getMetadata().siteManifest, game = host?.games.th075;
  if (!host || originalResourcesRequireImport(host, 'th075') || !game?.multiplayerRuntime || !game.th075MultiplayerAssets) return null;
  const local = await input.acquisition.readCurrent('th075', {gameVersion: input.settings.gameVersion});
  if (local.generation && local.installation?.source === 'local') return null;
  return {game: 'th075', runtimeVariant: 'multiplayer', entry: game.multiplayerRuntime,
    generation: null, th075SplitAssets: true, runtimeHost: host, publishedRuntime: !!host.shared.runtimeManifest,
    configure: {music: 'none'}};
}
function effectiveMusic(input: GamePreparationInput, generation: InstalledPackageGeneration | null, host: SiteManifest | null, splitAssets = false) {
  const {settings, acquisition} = input, hosted = host?.games[settings.gameId];
  const policy = PRODUCT_GAMES[settings.gameId].musicRuntime;
  const metadata = acquisition.getMetadata();
  return resolveEffectiveMusicMode({audio: settings.context.musicAvailability.audio,
    musicSources: 'sources' in policy ? policy.sources : [],
    embeddedOgg: settings.context.musicAvailability.embeddedOgg,
    midiAvailable: PRODUCT_GAMES[settings.gameId].musicCapabilities.midi && hosted?.music.midi.supported !== false,
    importServer: originalResourcesRequireImport(host, settings.gameId), remoteOggAdvertised: !!hosted?.music.ogg || splitAssets,
    remoteRevision: metadata.releaseCatalog?.games[settings.gameId]?.revision ?? null,
    installed: generation ? {revision: generation.descriptor.revision, oggFileIds: runtimeOggFileIds(generation.descriptor, input.productId), files: generation.files} : null,
    requested: settings.musicPreference, explicit: settings.musicPreferenceExplicit});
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
    ...(game === 'th02' ? {th02RapidFire: options.th02RapidFire} : {}),
    ...(game === 'th03' ? {th03RapidFire: options.th03RapidFire} : {}),
    ...(game === 'th03' && !isMultiplayer ? {th03FocusEnabled: options.th03FocusEnabled} : {}),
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
  if (String(initial.game) === 'th128') {
    const music = th128InstalledMusic(generation, settings.musicPreference, settings.context.musicAvailability.audio, initial.th128CloudLanguage);
    const practiceLanguage = th128LanguageAvailable(language) ? TH128_INSTALLED_LANGUAGE : language;
    const installedLanguage = initial.th128CloudLanguage?.id ?? th128MountedLanguage(generation);
    const mounted = th128InstalledConfigure(language, music, gameRuntimeOptions(input, practiceLanguage, music, host), installedLanguage);
    guard();
    if (mounted.languageFallback && !initial.th128CloudLanguage) input.onWarning?.(t('language.launchFallback',
      {language, reason: mounted.language === 'lang_en' ? 'English' : mounted.language === 'ja' ? '日本語' : '简体中文'}));
    input.onStatus?.(t('runtime.preparingResources', {resource: musicModeLabel(mounted.music, t)}));
    return {plan: {...initial, configure: mounted.configure, launcherControls: launcherControls()},
      language: mounted.language, music: mounted.music};
  }
  let music = effectiveMusic(input, generation, host, initial.th075SplitAssets);
  const catalog = buildLanguageCatalog({languageOptions: host?.games[settings.gameId]?.languageOptions,
    legacyLanguages: host?.games[settings.gameId]?.languages, offlineEntries: settings.context.languages,
    generation, translate: t, priority: languagePriority});
  const entry = selectLanguageEntry(catalog, language);
  let runtimePack: PreparedLanguagePack = null;
  const optional = linkAbortSignals(input.signal, input.optionalDownloadSignal);
  try {
    runtimePack = await prepareLanguagePack({game: settings.gameId, entry, baseUrl: input.baseUrl,
      signal: optional.signal, translate: t, fetchImpl: acquisition.fetchImpl, onProgress: input.onProgress,
      onLanguageDownloadActivity: input.onLanguageDownloadActivity, network: acquisition.languageNetwork, ...input.language});
  } catch (error) {
    guard();
    if (!input.optionalDownloadSignal?.aborted && error instanceof Error && error.name === 'AbortError') throw error;
    language = 'ja';
    input.onTransferHide?.();
    if (!input.optionalDownloadSignal?.aborted) input.onWarning?.(t('language.launchFallback', {language: entry?.title || entry?.id || t('language.fallbackName'), reason: preparationErrorText(error)}));
  } finally {optional.dispose();}
  guard();
  generation = await ensurePC98Disks(generation, acquisition, language, isMultiplayerProductId(input.productId), input.signal,
    input.replayWorkspace === true || input.replayPath !== undefined);
  guard();
  const musicPolicy=PRODUCT_GAMES[input.settings.gameId].musicRuntime;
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
  // A late TH14 spectator may reach any stage before background installation
  // can deliver its music. Use the same full soundtrack as the room preview.
  const th14Spectator = input.settings.gameId === 'th14' &&
    input.multiplayer?.kind === 'room' && input.multiplayer.options.netplaySpectator === true;
  const completeOgg = (music === 'ogg-akyu' && ['th01','th02','th03','th04'].includes(input.settings.gameId)) || input.multiplayer?.kind === 'room-preload' || th14Spectator ||
    ('requiresCompleteOgg' in musicPolicy && musicPolicy.requiresCompleteOgg) ||
    input.settings.gameId === 'th09' && (input.multiplayer?.kind === 'room' || input.replayPath !== undefined || input.replayWorkspace === true);
  if (input.optionalDownloadSignal?.aborted) music = 'none';
  ({generation, music} = await ensureOggStartup({generation, productId: input.productId, music, acquisition, signal: input.signal,
    completeSet: completeOgg,
    downloadSignal: input.optionalDownloadSignal, onMusicDownloadActivity: input.onMusicDownloadActivity,
    translate: t, onProgress: input.onProgress, onWarning: input.onWarning}));
  guard();
  if (input.optionalDownloadSignal?.aborted) music = 'none';
  if (music !== 'none') await input.prepareMidi(music);
  guard();
  const useOptionalAlbum = !('embeddedOgg' in musicPolicy && musicPolicy.embeddedOgg === true) || music === 'ogg-akyu';
  const ids = generation && oggMusic(music) && useOptionalAlbum ? runtimeOggFileIds(generation.descriptor, input.productId).filter(id => !!generation!.files[id]?.objectId) : [];
  const options = gameRuntimeOptions(input, language, music, host);
  const shared = sharedResources({game: settings.gameId, generation, host, language,
    thprac: settings.options.thpracEnabled, baseUrl: input.baseUrl, translate: t});
  const plan: RuntimePlan = {...initial, ...(generation && generation !== initial.generation ? {resourceGeneration: generation} : {}),
    configure: {language, music: musicTransport(music), resources: initial.th075SplitAssets || ids.length ? [] : remoteMusicResources(settings.gameId, music, host, input.baseUrl, t, input.productId),
      runtimeResources: initial.th075SplitAssets ? [] : remoteRuntimeResources(generation, host, metadata.releaseCatalog, acquisition.catalogUrl, t), runtimePack, sharedResources: shared, options},
    ...(generation ? {resourceFileIds: packageResourceIds(generation)} : {}),
    ...(ids.length ? {localOgg: {fileIds: completeOgg ? ids : ids.slice(0, 2), fallbackToMidi: PRODUCT_GAMES[settings.gameId].musicCapabilities?.midi === true}} : {}),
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
  await mountCloudLanguage(input, plan);
  input.onRuntimePlan?.(structuredClone(plan)); checkPreparationAbort(input.signal); return plan;
}
/** In-game TH09 room entry keeps the paused title engine alive. Warm its next
 * multiplayer resources without navigating or writing into that native epoch. */
export async function prepareRoomResourcePlan(input: GamePreparationInput): Promise<PreparedGamePlan> {
  if (input.multiplayer?.kind !== 'room-preload') throw new Error('Room resource preparation requires a room-entry intent');
  const request = requestFor(input, true), split = await th075RoomAssetPlan(input);
  const acquired = split ? null : await input.acquisition.acquire(request);
  const guard = () => checkPreparationAbort(input.signal);
  const plan = split ?? identityPlan(input, acquired!);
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
  const request = requestFor(input, true), split = await th075RoomAssetPlan(input);
  const acquired = split ? null : await input.acquisition.acquire(request);
  checkPreparationAbort(input.signal);
  const initial = split ?? await initialGamePlan(input, acquired!);
  if (input.multiplayer?.kind === 'room') initial.multiplayerProgram = {
    generation: new URL(input.multiplayer.options.netplayUrl).searchParams.get('runtimeGeneration') ?? undefined,
  };
  if (input.multiplayer?.kind === 'room-preload') initial.multiplayerProgram = {generation: input.multiplayer.runtimeGeneration};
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
    if (snapshot.epoch !== runtimeSnapshot.epoch || !snapshot.launched) return Promise.reject(new Error('Launch this prepared Runtime before starting background resources'));
    if (String(result.plan.game) === 'th128') return Promise.resolve();
    const deferred = acquired?.kind === 'managed' && input.multiplayer?.kind !== 'room' && input.multiplayer?.kind !== 'room-preload' ? acquired.deferredUpdate : null;
    const deferredUpdate = deferred ? {...deferred, generation: result.plan.resourceGeneration ?? deferred.generation} : null;
    background = startPreparedGameBackground({input, prepared: result, epoch: runtimeSnapshot.epoch!, deferredUpdate});
    return background;
  }};
}
