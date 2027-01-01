import {gamePreferencesForLocalProfile, gamePreferenceStorageKey, languagePreferenceStorageKey, sharedTouchPreferenceStorageKey,
  type GamePreferenceStorage} from '../../src/launcher/game-preferences.mts';
import {keyboardStorageKeys} from '../../src/launcher/keyboard-preferences.mts';
import {gamepadStorageKey} from '../../src/launcher/gamepad-mapping.mts';
import {th09LocalInputKey} from '../../src/launcher/th09-local-input.mts';
import {touchLayoutStorageKey} from '../../src/launcher/touch-layout-model.mts';
import {multiplayerReplayAutoSaveStorageKey} from '../../src/launcher/multiplayer-preferences.mts';
import {quickChatVolumeKey} from './site-preferences';
import {touchLayoutSuffix} from './touch-layout';

export const globalProfile = 'global';
const selector = (game: string) => 'eagler-touhou-use-global-v1-' + game;
const copying = 'copying';
export const inputSuffix = (game: string, useGlobal: boolean) => useGlobal ? '' : '-local-' + game;

export function touchOptionsKey(game: string, useGlobal: boolean) {
  return sharedTouchPreferenceStorageKey + (game === 'th01' ? '-th01' : '') + inputSuffix(game, useGlobal);
}

// Snapshot both orientations, presets and unassigned seats before publishing
// the choice. A later switch only changes the selector.
export function selectProfile(storage: GamePreferenceStorage, game: string, useGlobal: boolean) {
  const key = selector(game);
  const saved = storage.getItem(key);
  if (saved === null || saved === copying) {
    const legacy = saved === null && hasLegacyProfile(storage, game);
    // A quota failure after copying options must not look like an old profile
    // on reload. Retry from the current global values on the next switch.
    if (!legacy) storage.setItem(key, copying);
    const family = game === 'th075' || game === 'th19' ? game : undefined;
    const suffix = inputSuffix(game, false);
    const copy = (from: string, to: string, snapshot?: (value: string) => string) => {
      const value = storage.getItem(from);
      if (value !== null) storage.setItem(to, snapshot ? snapshot(value) : value);
      else storage.removeItem?.(to);
    };
    for (const source of [
      ...Object.values(keyboardStorageKeys(family)), gamepadStorageKey(family),
      touchLayoutStorageKey + touchLayoutSuffix(game), quickChatVolumeKey,
      ...(game === 'th09' ? [th09LocalInputKey] : []),
    ]) copy(source, source + suffix);
    copy(touchOptionsKey(game, true), touchOptionsKey(game, false));
    const local = gamePreferenceStorageKey(game);
    const language = languagePreferenceStorageKey(game);
    const replay = multiplayerReplayAutoSaveStorageKey(game + 'mp');
    if (!legacy) {
      copy(gamePreferenceStorageKey(globalProfile), local, raw => gamePreferencesForLocalProfile(raw, game));
      copy(languagePreferenceStorageKey(globalProfile), language);
      if (game === 'th09' || game === 'th19') copy(multiplayerReplayAutoSaveStorageKey(globalProfile), replay);
    }
  }
  storage.setItem(key, useGlobal ? '1' : '0');
}

function hasLegacyProfile(storage: GamePreferenceStorage, game: string) {
  if (storage.getItem(languagePreferenceStorageKey(game)) ||
      storage.getItem(multiplayerReplayAutoSaveStorageKey(game + 'mp')) !== null) return true;
  const raw = storage.getItem(gamePreferenceStorageKey(game));
  try {
    const previous = JSON.parse(raw || 'null');
    return !!(previous && (previous.music || Object.keys(previous.options ?? {}).length));
  } catch {return false;}
}

/** An unreadable selector gives no authority to write the global profile. */
export function usesGlobalSettings(storage: GamePreferenceStorage | null, game: string, {migrate = true} = {}) {
  if (!storage) return true;
  try {
    const saved = storage.getItem(selector(game));
    if (saved !== null) return saved !== '0';
    if (!hasLegacyProfile(storage, game)) return true;
  } catch {return undefined;}
  // Keep an old game readable when storage is full. A volume retry only
  // needs to locate its existing record, without copying input settings.
  if (migrate) try {selectProfile(storage, game, false);} catch {}
  return false;
}
