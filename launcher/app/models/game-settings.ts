import {globalProfile, selectProfile, touchOptionsKey, usesGlobalSettings} from './game-profile';
import {loadGameVersion, persistGameVersion, GAME_VERSIONS} from "../../package/game-version.mjs";
import type {GameVersion} from "../../src/contracts/package-read-models.mts";
import {
  SHARED_TOUCH_OPTION_NAMES, applySharedTouchPreferences, loadOrInitializeSharedTouchPreferences,
  loadStoredGamePreferences, loadStoredLanguagePreference, persistSharedTouchPreferences,
  persistStoredGamePreferences, touchMovementUsesJoystick, normalizeTh05MultiplayerDisplay, normalizeGameVolume,
  type GameOptions, type GamePreferenceStorage, type MusicMode,
} from '../../src/launcher/game-preferences.mts';
import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, productFeatureAvailable,
  type ProductId, type GameId} from '../../src/contracts/product-catalog.mts';
import {createMultiplayerPreferenceStore} from '../../src/launcher/multiplayer-preferences.mts';
import {resolvePreferredGameLanguage, type LanguageCatalogEntry} from '../../src/launcher/language-catalog.mts';
import {resolveEffectiveMusicMode, resolveMusicAvailability, type MusicAvailabilityInput} from '../../src/launcher/music-availability.mts';

export interface SettingsContext {
  productId: ProductId;
  uiLocale: string;
  hostFeatures?: Parameters<typeof productFeatureAvailable>[2];
  languages: readonly LanguageCatalogEntry[];
  musicAvailability: MusicAvailabilityInput;
  webMidiAvailable: boolean;
  /** Original mobile disclosure default, supplied by the browser host. */
  mobile: boolean;
  /** A seated player's room may prohibit touch-unlimited. */
  forbidUnlimitedMovement?: boolean;
  beautyInstalled?: boolean;
}
function musicAvailabilityForContext(context: SettingsContext): MusicAvailabilityInput & {musicSources: readonly string[]} {
  const policy = PRODUCT_GAMES[gameIdForProduct(context.productId)].musicRuntime;
  return {...context.musicAvailability, musicSources: 'sources' in policy ? policy.sources : []};
}
export interface SettingsDisclosureState {touch: boolean; files: boolean; display: boolean; audio: boolean; advanced: boolean}
export interface SettingsSnapshot {
  context: SettingsContext;
  gameId: GameId;
  preferenceId: ProductId;
  multiplayer: boolean;
  shareSingleplayerSettings: boolean;
  useGlobalSettings: boolean;
  replayAutoSave?: boolean;
  options: Readonly<GameOptions>;
  music: MusicMode;
  musicPreference: MusicMode;
  musicPreferenceExplicit: boolean;
  language: string;
  gameVersion: GameVersion;
  disclosure: Readonly<SettingsDisclosureState>;
  revision: number;
}
export interface SettingsChange {
  previous: SettingsSnapshot | null;
  current: SettingsSnapshot;
  reason: 'hydrate' | 'host-restore' | 'locale-restore' | 'context' | 'option' | 'music' | 'language' | 'profile' | 'sharing' | 'game-version' | 'preview' | 'presentation' | 'replay-auto-save';
}

/** Original settings event policy, independent of Runtime/save ownership.
 * Main app4880–4904 resets ordinary options, including the MIDI device4483.
 * Sensitivity/opacity8914–8943 are live; lobby language/music/frame limit
 * 6587–6603 only persist. Session MIDI enable/disable has its own successful
 * permission/switch boundary4446–4474 and is intentionally outside this model. */
export function settingsChangeResetsRuntime({previous, current, reason}: SettingsChange): boolean {
  if (!previous) return false;
  switch (reason) {
    case 'hydrate': return previous.context.productId !== current.context.productId;
    case 'profile': case 'sharing': return true;
    case 'game-version': return previous.gameVersion !== current.gameVersion;
    case 'language': return !current.multiplayer && previous.language !== current.language;
    case 'music': return !current.multiplayer && (previous.music !== current.music
      || previous.musicPreference !== current.musicPreference
      || previous.musicPreferenceExplicit !== current.musicPreferenceExplicit);
    case 'option': return (Object.keys(current.options) as (keyof GameOptions)[]).some(name =>
      previous.options[name] !== current.options[name]
      && name !== 'touchSensitivity' && name !== 'touchControlOpacity'
      && name !== 'bgmVolume' && name !== 'sfxVolume'
      && name !== 'th03ReducedFlash'
      && !(current.multiplayer && name === 'frameLimit60Enabled'));
    case 'host-restore': case 'locale-restore': case 'context': case 'preview': case 'presentation': case 'replay-auto-save': return false;
  }
}
const volumeNames = ['bgmVolume', 'sfxVolume'] as const;
type Volumes = Pick<GameOptions, typeof volumeNames[number]>;
export type RuntimeVolumeChange = {previous: Volumes; next: Volumes; source: 'preview' | 'panel' | 'game'};
type SliderOption = keyof Volumes | 'touchSensitivity';
type PreviewSource = 'slider' | 'panel';
type Preference = keyof GameOptions | 'music' | 'language';
export interface GameSettingsModel {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SettingsSnapshot | null;
  hydrate(context: SettingsContext, options?: {resetDisclosure?: boolean}): void;
  /** Main first-Host/subset preference restoration does not reset Runtime. */
  restoreHostPreferences(context: SettingsContext): void;
  /** Main locale event rereads all preferences only while unlaunched. */
  restoreLocalePreferences(context: SettingsContext): void;
  /** Called once by document entry after routed preferences, before Host apply. */
  applyBootTouchPreview(): void;
  refreshContext(context: SettingsContext): void;
  setMovementRestriction(forbidden: boolean): void;
  setTouchSettingsPriority(mobile: boolean): void;
  setOption<K extends keyof GameOptions>(name: K, value: GameOptions[K]): void;
  previewOption(name: SliderOption, value: number): void;
  receiveVolumes(change: RuntimeVolumeChange): void;
  cancelPreview(name: SliderOption): void;
  commitPreview(name: SliderOption): void;
  restoreRoomSettings(saved: SettingsSnapshot): void;
  setMusic(value: MusicMode, options?: {prepare?: boolean}): void;
  setLanguage(value: string): void;
  setGameVersion(value: GameVersion): void;
  getGameVersion(game: GameId): GameVersion;
  getGameVersionsRevision(): number;
  setGameVersions(games: readonly GameId[], value: GameVersion): GameId[];
  setUseGlobalSettings(enabled: boolean): boolean;
  setShareSingleplayerSettings(enabled: boolean): void;
  setReplayAutoSave(enabled: boolean): void;
  setDisclosure(name: keyof SettingsDisclosureState, open: boolean): void;
}

/** One document-lived settings authority for library and lobby. Storage is an
 * explicit browser dependency; constructing this owner is safe during render. */
export function createGameSettingsModel({storage, onChange, onVolumeSaveFailed}: {
  storage: GamePreferenceStorage | null;
  onVolumeSaveFailed?: () => void;
  onChange?: (change: SettingsChange) => void;
}): GameSettingsModel {
  const listeners = new Set<() => void>();
  const multiplayerPreferences = createMultiplayerPreferenceStore({storage});
  let snapshot: SettingsSnapshot | null = null;
  let savedVolumes: Volumes;
  let profileUnreadable = false;
  let revision = 0;
  let gameVersionsRevision = 0;
  const disclosures: Partial<Record<'singleplayer' | 'multiplayer', SettingsDisclosureState>> = {};
  const previews = new Map<keyof GameOptions, {source: PreviewSource; start: number}>();
  const notify = () => {for (const listener of listeners) listener();};
  function publish(next: Omit<SettingsSnapshot, 'revision'>, reason: SettingsChange['reason']) {
    const previous = snapshot;
    if (previous?.gameId === next.gameId && previous.gameVersion !== next.gameVersion) gameVersionsRevision++;
    snapshot = Object.freeze({...next, options: Object.freeze({...next.options}), revision: ++revision});
    notify();
    onChange?.({previous, current: snapshot, reason});
  }
  function required() {
    if (!snapshot) throw new Error('Settings have not been hydrated');
    return snapshot;
  }
  function getGameVersion(game: GameId): GameVersion {
    if (game === 'th075') return 'original';
    return snapshot?.gameId === game ? snapshot.gameVersion : loadGameVersion(storage, game);
  }
  function setGameVersions(games: readonly GameId[], value: GameVersion): GameId[] {
    const state = required();
    if (!GAME_VERSIONS.includes(value)) return [];
    const changed = [...new Set(games)].filter(game => getGameVersion(game) !== value &&
      (value !== 'beauty' || game !== 'th075' && (game !== state.gameId || state.context.beautyInstalled !== false)));
    if (!changed.length) return changed;
    // Save the whole batch before notifying, so the selected game's regular
    // version-change callback observes the same preferences as the library.
    for (const game of changed) persistGameVersion(storage, game, value);
    if (changed.includes(state.gameId)) publish({...state, gameVersion: value}, 'game-version');
    else {gameVersionsRevision++; notify();}
    return changed;
  }
  function trackPreview(name: SliderOption, current: number, next: number, source: PreviewSource) {
    const previous = previews.get(name);
    const start = previous?.source === source ? previous.start : current;
    if (start === next) previews.delete(name);
    else previews.set(name, {source, start});
  }
  function commitPreferences(...names: Preference[]) {
    const state = required();
    const edited = new Set(names);
    const {options, gameId, useGlobalSettings} = state;
    const touchEdits = SHARED_TOUCH_OPTION_NAMES.filter(name =>
      edited.has(name) && !(name === 'touchMovementMode' && gameId === 'th128'));
    if (touchEdits.length) {
      const key = touchOptionsKey(gameId, useGlobalSettings);
      const current = loadOrInitializeSharedTouchPreferences(storage, options, key);
      const nextTouch = {...options, ...current};
      for (const name of touchEdits) {
        Object.assign(nextTouch, {[name]: options[name]});
        if (useGlobalSettings) edited.delete(name);
      }
      persistSharedTouchPreferences(storage, nextTouch, key);
    }
    const volumes = volumeNames.filter(name => edited.has(name));
    // A denied initial read can leave global defaults on screen for a game
    // with its own profile. Resolve only that case, keeping an open profile
    // stable if another tab changes its selection during an ordinary edit.
    const target = volumes.length && profileUnreadable
      ? usesGlobalSettings(storage, gameId, {migrate: false}) : useGlobalSettings;
    const failure = target === undefined ? {previousOptions: undefined} :
      persistStoredGamePreferences({storage, preferenceId: target ? globalProfile : gameId,
        renderScaleGame: target ? gameId : undefined, preferences: state, language: state.language, edited});
    if (!volumes.length) return;
    profileUnreadable = target === undefined;
    if (!failure) {
      for (const name of volumes) savedVolumes[name] = options[name];
      if (target !== undefined && target !== useGlobalSettings) publish({...state, useGlobalSettings: target}, 'preview');
      return;
    }
    // Another page may have saved a newer value. Keep unrelated live previews
    // and use the last local confirmation only if reading the profile failed.
    const restored = {...options};
    for (const name of volumes) {
      if (failure.previousOptions !== undefined) savedVolumes[name] = normalizeGameVolume(failure.previousOptions?.[name]);
      restored[name] = savedVolumes[name];
    }
    publish({...state, useGlobalSettings: target ?? useGlobalSettings, options: restored}, 'preview');
    onVolumeSaveFailed?.();
  }
  function read(context: SettingsContext, reason: SettingsChange['reason']) {
    const gameId = gameIdForProduct(context.productId), multiplayer = isMultiplayerProductId(context.productId);
    const shareSingleplayerSettings = true;
    previews.clear();
    const profile = usesGlobalSettings(storage, gameId);
    profileUnreadable = profile === undefined;
    const useGlobalSettings = profile ?? true;
    const preferenceId = gameId;
    const storageId = useGlobalSettings ? globalProfile : gameId;
    const disclosureKey = multiplayer ? 'multiplayer' : 'singleplayer';
    const disclosure = disclosures[disclosureKey] ?? {touch: context.mobile, files: true, display: true, audio: false, advanced: false};
    disclosures[disclosureKey] = disclosure;
    const normalized = loadStoredGamePreferences({storage, preferenceId: storageId,
      context: {renderScaleGame: useGlobalSettings ? gameId : undefined,
        uiLocale: context.uiLocale, touchEnabledByDefault: context.mobile, thpracAvailable: productFeatureAvailable(gameId, 'thprac', context.hostFeatures),
        webAudioAvailable: context.musicAvailability.audio,
        ...(gameId === 'th128' ? {defaultTouchMovementMode: 'touch'} : gameId === 'th01' ? {defaultTouchMovementMode: 'joystick'} : {}),
        externalMidiAvailable: PRODUCT_GAMES[gameId].musicCapabilities.midi && context.webMidiAvailable}});
    const defaults = useGlobalSettings && gameId === 'th01'
      ? {...normalized.options, touchMovementMode: 'joystick' as const} : normalized.options;
    const options = applySharedTouchPreferences(normalized.options,
      loadOrInitializeSharedTouchPreferences(storage, defaults, touchOptionsKey(gameId, useGlobalSettings)));
    savedVolumes = {bgmVolume: options.bgmVolume, sfxVolume: options.sfxVolume};
    if (gameId === 'th128') options.touchMovementMode = normalized.options.touchMovementMode;
    const product=PRODUCT_GAMES[gameId];
    if('touchMovementModes' in product){
      if(!(product.touchMovementModes as readonly string[]).includes(options.touchMovementMode))options.touchMovementMode=product.touchMovementModes[0];
      options.touchFocusMode='hold-button';
    }
    if (multiplayer) options.thpracEnabled = false;
    const savedLanguage = loadStoredLanguagePreference({storage, preferenceId: storageId});
    const musicPreference = gameId === 'th128'
      ? normalized.musicPreferenceExplicit && normalized.musicPreference === 'none' ? 'none' : 'ogg-full'
      : normalized.musicPreference;
    const languageLocale = gameId === 'th128' ? 'ja' : gameId === 'th13' && !savedLanguage ? 'zh-CN' : context.uiLocale;
    publish({context, gameId, preferenceId, multiplayer, shareSingleplayerSettings, useGlobalSettings, disclosure: {...disclosure}, options,
      ...(['th09mp','th19mp'].includes(context.productId) ? {replayAutoSave: multiplayerPreferences.replayAutoSave(context.productId, useGlobalSettings)} : {}),
      music: resolveEffectiveMusicMode({...musicAvailabilityForContext(context), requested: musicPreference, explicit: normalized.musicPreferenceExplicit}),
      musicPreference, musicPreferenceExplicit: normalized.musicPreferenceExplicit,
      gameVersion: gameId === 'th075' || gameId === 'th128' ? 'original' : loadGameVersion(storage, gameId),
      language: resolvePreferredGameLanguage(context.languages, savedLanguage, languageLocale)}, reason);
  }
  return Object.freeze({
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    getSnapshot: () => snapshot,
    // Explicit preference reread. The root preserves main's same-card library
    // reopen without hydration; a fresh lobby iframe lifetime rereads settings
    // and resets only that lifetime's disclosure presentation.
    hydrate(context: SettingsContext, options?: {resetDisclosure?: boolean}) {
      if (options?.resetDisclosure) delete disclosures[isMultiplayerProductId(context.productId) ? 'multiplayer' : 'singleplayer'];
      read(context, 'hydrate');
    },
    restoreHostPreferences(context: SettingsContext) {
      // Main1500–1521 restores selected/subset preferences without resetRuntime,
      // even if the first Host selects a different product from the local catalog.
      read(context, 'host-restore');
    },
    restoreLocalePreferences(context: SettingsContext) {
      // Main4840–4845: the document host owns the !launched guard. Unlike an
      // ordinary metadata/hint render, this explicit event rereads preferences.
      read(context, 'locale-restore');
    },
    applyBootTouchPreview() {
      const state = required();
      if (state.options.touchEnabled) return;
      // Main9742–9751 is one session write, not a durable setting or a sticky
      // overlay. The document host owns the single entry call; later preference
      // restoration may replace this flag without reopening/reapplying preview.
      publish({...state, options: {...state.options, touchEnabled: true}}, 'preview');
    },
    refreshContext(context: SettingsContext) {
      const state = required();
      if (context.productId !== state.context.productId) {read(context, 'hydrate'); return;}
      const options = {...state.options};
      // Main4750–4751 has this one render-time option normalization. Other
      // choices, including language and disconnected MIDI output, stay in memory.
      if (state.multiplayer || !productFeatureAvailable(state.gameId, 'thprac', context.hostFeatures)) options.thpracEnabled = false;
      publish({...state, context, options,
        music: resolveEffectiveMusicMode({...musicAvailabilityForContext(context), requested: state.musicPreference, explicit: state.musicPreferenceExplicit})}, 'context');
    },
    setMovementRestriction(forbidden: boolean) {
      const state = required();
      if (!!state.context.forbidUnlimitedMovement === forbidden) return;
      // Main room messages update the live rule (app552–554), then setOption
      // reads it synchronously (4881). A room rule/seat change must not reread
      // preferences, especially when durable storage rejected a session edit.
      publish({...state, context: {...state.context, forbidUnlimitedMovement: forbidden}}, 'context');
    },
    setTouchSettingsPriority(mobile: boolean) {
      const state = required();
      if (state.context.mobile === mobile) return;
      // Main9755–9771 reorders the existing groups only. A pointer change must
      // not reread preferences or reset the user's current disclosure state.
      publish({...state, context: {...state.context, mobile}}, 'context');
    },
    setOption<K extends keyof GameOptions>(name: K, value: GameOptions[K]) {
      const state = required();
      if (name === 'touchMovementMode' && value === 'touch-unlimited' && state.context.forbidUnlimitedMovement) throw new Error('room.movementRequired');
      if (name === 'thpracEnabled' && (state.multiplayer || !productFeatureAvailable(state.gameId, 'thprac', state.context.hostFeatures))) return;
      const previewed = previews.delete(name);
      if (state.options[name] === value) {
        if (previewed) commitPreferences(name);
        return;
      }
      const options = {...state.options, [name]: value};
      if (name === 'th05MultiplayerDisplay') options.th05MultiplayerDisplay = normalizeTh05MultiplayerDisplay(value);
      if (name === 'touchMovementMode' && touchMovementUsesJoystick(value) && options.touchFocusMode === 'two-finger') options.touchFocusMode = 'hold-button';
      if (name === 'touchSensitivity') options.touchSensitivity = Math.max(100, Math.min(300, Math.round(Number(value) || 100)));
      if (name === 'touchControlOpacity') options.touchControlOpacity = Math.max(20, Math.min(100, Math.round(Number(value) / 5) * 5 || 20));
      if (name === 'bgmVolume') options.bgmVolume = normalizeGameVolume(value);
      if (name === 'sfxVolume') options.sfxVolume = normalizeGameVolume(value);
      publish({...state, options}, 'option');
      if (name === 'touchMovementMode' && options.touchFocusMode !== state.options.touchFocusMode) commitPreferences(name, 'touchFocusMode');
      else commitPreferences(name);
    },
    previewOption(name: SliderOption, value: number) {
      const state = required();
      const next = name === 'touchSensitivity'
        ? Math.max(100, Math.min(300, Math.round(value) || 100)) : normalizeGameVolume(value);
      if (state.options[name] === next) return;
      trackPreview(name, state.options[name], next, 'slider');
      publish({...state, options: {...state.options, [name]: next}}, 'preview');
    },
    receiveVolumes({previous, next, source}: RuntimeVolumeChange) {
      const state = required();
      const options = {...state.options};
      const confirmed: (keyof Volumes)[] = [];
      for (const name of volumeNames) {
        if (previous[name] !== next[name]) {
          options[name] = normalizeGameVolume(next[name]);
          if (source === 'game') {
            previews.delete(name);
            confirmed.push(name);
          } else trackPreview(name, previous[name], options[name], 'panel');
        }
        if (source === 'panel' && previews.get(name)?.source === 'panel') {
          previews.delete(name);
          confirmed.push(name);
        }
      }
      if (options.bgmVolume !== state.options.bgmVolume || options.sfxVolume !== state.options.sfxVolume)
        publish({...state, options}, source === 'preview' ? 'preview' : 'option');
      if (confirmed.length) commitPreferences(...confirmed);
    },
    cancelPreview(name: SliderOption) {
      const preview = previews.get(name);
      if (preview?.source !== 'slider') return;
      previews.delete(name);
      const state = required();
      publish({...state, options: {...state.options, [name]: preview.start}}, 'preview');
    },
    commitPreview(name: SliderOption) {
      if (previews.get(name)?.source !== 'slider') return;
      previews.delete(name);
      commitPreferences(name);
    },
    restoreRoomSettings(saved: SettingsSnapshot) {
      const state = required();
      if (saved.context.productId !== state.context.productId) return;
      persistGameVersion(storage, state.gameId, saved.gameVersion);
      if (saved.useGlobalSettings !== state.useGlobalSettings) {
        if (!storage) return;
        try { selectProfile(storage, state.gameId, saved.useGlobalSettings); } catch { return; }
        read(state.context, 'host-restore');
        return;
      }
      const edited = new Set<Preference>();
      for (const key of Object.keys(saved.options) as (keyof GameOptions)[]) {
        if (key !== 'bgmVolume' && key !== 'sfxVolume' && saved.options[key] !== state.options[key]) edited.add(key);
      }
      if (state.language !== saved.language) edited.add('language');
      if (state.musicPreference !== saved.musicPreference || state.musicPreferenceExplicit !== saved.musicPreferenceExplicit) edited.add('music');
      // Keep current metadata and drawer presentation; restore the configuration
      // as one transaction rather than emitting one reload per option.
      publish({...state, preferenceId: state.gameId,
        shareSingleplayerSettings: true,
        options: {...saved.options, bgmVolume: state.options.bgmVolume, sfxVolume: state.options.sfxVolume}, music: saved.music,
        musicPreference: saved.musicPreference, musicPreferenceExplicit: saved.musicPreferenceExplicit,
        language: saved.language, gameVersion: saved.gameVersion}, 'host-restore');
      commitPreferences(...edited);
    },
    setMusic(value: MusicMode, options?: {prepare?: boolean}) {
      const state = required(), availability = resolveMusicAvailability(state.context.musicAvailability);
      if (state.gameId === 'th128') {
        if (value === 'ogg-stream') value = 'ogg-full';
        if (value !== 'ogg-full' && value !== 'none' || value === 'ogg-full' && !availability.audio) return;
        publish({...state, music: value === 'ogg-full' && !availability.ogg ? 'none' : value,
          musicPreference: value, musicPreferenceExplicit: true}, 'music');
        commitPreferences('music');
        return;
      }
      if (value === 'ogg-akyu' && !musicAvailabilityForContext(state.context).musicSources.includes('akyu')) return;
      if (value === 'midi' && !availability.midi || value.startsWith('ogg-') &&
          (!availability.audio || !availability.ogg && !options?.prepare)) return;
      publish({...state, music: value, musicPreference: value, musicPreferenceExplicit: true}, 'music'); commitPreferences('music');
    },
    setLanguage(value: string) {
      const state = required();
      if (!state.context.languages.some(entry => entry.id === value)) return;
      publish({...state, language: value}, 'language'); commitPreferences('language');
    },
    setGameVersion(value: GameVersion) {
      setGameVersions([required().gameId], value);
    },
    getGameVersion,
    getGameVersionsRevision: () => gameVersionsRevision,
    setGameVersions,
    setDisclosure(name: keyof SettingsDisclosureState, open: boolean) {
      const state = required();
      if (state.disclosure[name] === open) return;
      const disclosure = {...state.disclosure, [name]: open};
      disclosures[state.multiplayer ? 'multiplayer' : 'singleplayer'] = disclosure;
      publish({...state, disclosure}, 'presentation');
    },
    setUseGlobalSettings(enabled: boolean) {
      const state = required();
      if (enabled === state.useGlobalSettings) return true;
      if (!storage) return false;
      try { selectProfile(storage, state.gameId, enabled); } catch {return false;}
      read(state.context, 'profile');
      return true;
    },
    setShareSingleplayerSettings(_enabled: boolean) {
      // Common game settings always use the original game's preference record.
      // Retain this port for older callers without allowing them to split it.
    },
    setReplayAutoSave(enabled: boolean) {
      const state = required();
      if (!['th09mp','th19mp'].includes(state.context.productId) || state.replayAutoSave === enabled) return;
      multiplayerPreferences.persistReplayAutoSave(state.context.productId, enabled, state.useGlobalSettings);
      publish({...state, replayAutoSave: enabled}, 'replay-auto-save');
    },
  });
}
