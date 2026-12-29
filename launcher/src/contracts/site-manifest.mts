import { RUNTIME_MANIFEST_FILE, parseRuntimeGenerationPath } from "./runtime-generations.mjs";
import {legacyPreloadPath} from './legacy-preload.mjs';
import {
  HOST_PROTOCOL,
  isHostRuntimeFeatureId,
  PRODUCT_GAMES,
  isGameId,
  type GameId,
  type HostRuntimeFeatures,
  productRequiresImport,
} from "./product-catalog.mjs";
import {
  RESOURCE_MODE_EXTERNAL,
  RESOURCE_MODE_HOSTED,
  RESOURCE_MODE_IMPORT,
  normalizeResourceMode,
  type ResourceMode,
} from "./resource-mode.mjs";

export const SITE_MANIFEST_SCHEMA = "eagler-touhou/site-manifest/1";
export const SITE_MANIFEST_FILE = "site-manifest.json";
export const TH128_MULTIPLAYER_PREVIEW_PROFILE = "th128-multiplayer-local-preview";

/** The cooperative program is pinned separately from the single-player Runtime. */
export function th128MultiplayerPreviewGeneration(entry: unknown): string | null {
  if (typeof entry !== "string") return null;
  const path = parseRuntimeGenerationPath(entry.replace(/\?hosted=1$/, ""));
  return path?.root === "runtime/th128/multiplayer/" && path.file === "th128.html" ? path.generation : null;
}

export interface SiteGameData {
  path: string;
  bytes: number;
  sha256: string;
  version: string;
  layout: string;
  /** Development-only source path used to seed the local Package Store. */
  source?: string;
}

export interface SiteMidiManifest {
  files: string[];
  sizes?: number[];
  /** Concrete publication support; false means the Runtime/product must not expose MIDI. */
  supported?: boolean;
  [key: string]: unknown;
}

export interface SiteOggManifest {
  version: string;
  files: string[];
  sizes: number[];
  sha256: string[];
  [key: string]: unknown;
}

export interface SiteLanguagePack {
  url: string;
  bytes: number;
  sha256: string;
  runtimeVersion: string;
  files?: number;
  [key: string]: unknown;
}

export interface SiteLanguageOption {
  id: string;
  title?: string;
  pack: SiteLanguagePack | null;
  [key: string]: unknown;
}

export interface SiteGameManifest {
  runtime: string;
  /** Override the shared original-data policy for this game. Import mode remains authoritative. */
  gameDataImportOnly?: boolean;
  multiplayerRuntime?: string;
  th075MultiplayerAssets?: {path: string; sha256: string};
  gameData: SiteGameData;
  music: {
    midi: SiteMidiManifest;
    ogg?: SiteOggManifest | null;
    [key: string]: unknown;
  };
  features?: HostRuntimeFeatures;
  th128LanguagePacks?: {normal: {ja: string; lang_en?: string; 'lang_zh-hans'?: string}; multiplayer?: string};
  languageOptions?: SiteLanguageOption[];
  languages?: SiteLanguageOption[];
  offlineCompatibility?: unknown;
  [key: string]: unknown;
}

export interface SiteManifestShared {
  /** Additive schema-1 extension; absent only in legacy/development manifests. */
  runtimeManifest?: typeof RUNTIME_MANIFEST_FILE;
  testBuild?: boolean;
  resourceMode: ResourceMode;
  /** Require local original game data and music; fonts and translations may download. */
  gameDataImportOnly?: boolean;
  vanillaFont?: string;
  unicodeFont?: string;
  netplayRelay?: string;
  /** Ordered alternative entries to the same Relay process. */
  netplayRelayFallbacks?: string[];
  netplayTelemetry?: string;
  gameDataFallback?: { url: string; hint?: string; [key: string]: unknown };
  [key: string]: unknown;
}

export interface SiteManifest {
  schema: typeof SITE_MANIFEST_SCHEMA;
  protocol: typeof HOST_PROTOCOL;
  profile: string;
  shared: SiteManifestShared;
  games: Partial<Record<GameId, SiteGameManifest>>;
  [key: string]: unknown;
}

type UnknownRecord = Record<string, unknown>;

const SHA256 = /^[a-f0-9]{64}$/i;
const SHA256_VERSION = /^sha256-[a-f0-9]{64}$/i;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validMusicFileName(value: unknown, suffix: "mid" | "ogg" | "(?:ogg|flac)"): value is string {
  return typeof value === "string" &&
    new RegExp(`^[A-Za-z0-9][A-Za-z0-9._-]*\\.${suffix}$`, "i").test(value);
}

function validMusicFiles(value: unknown, extension: "mid" | "ogg" | "(?:ogg|flac)", allowEmpty: boolean): value is string[] {
  return Array.isArray(value) && (allowEmpty || value.length > 0) &&
    new Set(value).size === value.length && value.every(file => validMusicFileName(file, extension));
}

function validMusicSizes(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length &&
    value.every(size => Number.isSafeInteger(size) && size > 0);
}

function validMidiManifest(value: unknown): value is SiteMidiManifest {
  if (!isRecord(value) || !validMusicFiles(value.files, "mid", true)) return false;
  return (value.sizes == null || validMusicSizes(value.sizes, value.files.length)) &&
    (value.supported == null || typeof value.supported === "boolean");
}

function validOggManifest(value: unknown, gameId: GameId): value is SiteOggManifest | null | undefined {
  if (value == null) return true;
  if (!isRecord(value)) return false;
  const files = value.files;
  const sizes = value.sizes;
  const sha256 = value.sha256;
  return typeof value.version === "string" && SHA256_VERSION.test(value.version) &&
    validMusicFiles(files, gameId === "th14" ? "(?:ogg|flac)" : "ogg", false) && validMusicSizes(sizes, files.length) &&
    Array.isArray(sha256) && files.length === sha256.length &&
    sha256.every(hash => typeof hash === "string" && SHA256.test(hash));
}

function validLanguagePack(value: unknown): value is SiteLanguagePack {
  return isRecord(value) && typeof value.url === "string" && !!value.url &&
    Number.isSafeInteger(value.bytes) && Number(value.bytes) > 0 &&
    typeof value.sha256 === "string" && SHA256.test(value.sha256) &&
    typeof value.runtimeVersion === "string" && !!value.runtimeVersion &&
    (value.files == null || (Number.isSafeInteger(value.files) && Number(value.files) >= 0));
}

function sameLanguagePack(left: SiteLanguagePack, right: SiteLanguagePack): boolean {
  return left.url === right.url && left.bytes === right.bytes &&
    left.sha256.toLowerCase() === right.sha256.toLowerCase() &&
    left.runtimeVersion === right.runtimeVersion && left.files === right.files;
}

function validLanguageCatalogs(value: UnknownRecord, localBaseline: readonly string[] | null, gameId: string): boolean {
  const hasLanguages = value.languages != null;
  const hasOptions = value.languageOptions != null;
  // Development and old third-party schema-1 manifests may omit both fields.
  if (!hasLanguages && !hasOptions) return localBaseline === null;
  if (!Array.isArray(value.languages) || !Array.isArray(value.languageOptions)) return false;

  const baseline = new Set(localBaseline ?? ["ja"]);
  const packaged = new Map<string, SiteLanguagePack>();
  for (const raw of value.languages) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id || baseline.has(raw.id) ||
        packaged.has(raw.id) || !validLanguagePack(raw.pack)) return false;
    packaged.set(raw.id, raw.pack);
  }

  const selectable = new Set<string>();
  let builtIn = 0;
  let embedded = 0;
  for (const raw of value.languageOptions) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id || selectable.has(raw.id)) return false;
    selectable.add(raw.id);
    if (baseline.has(raw.id)) {
      if (raw.pack != null) return false;
      builtIn++;
      continue;
    }
    if (gameId === "th03" && raw.pack === null && !packaged.has(raw.id) &&
        ["lang_zh-hans", "lang_en", "lang_zh-hant"].includes(raw.id)) {
      embedded++;
      continue;
    }
    const pack = packaged.get(raw.id);
    if (!pack || !validLanguagePack(raw.pack) || !sameLanguagePack(pack, raw.pack)) return false;
  }
  return builtIn === baseline.size && selectable.size === packaged.size + embedded + baseline.size;
}

export function importSharedTargets(gameId: GameId): readonly string[] {
  const product = PRODUCT_GAMES[gameId];
  return "requiredShared" in product ? product.requiredShared : ["/msgothic.ttc", "/unifont.otf"];
}

function validOfflineCompatibility(item: UnknownRecord, resourceMode: ResourceMode, gameId: GameId, localBaseline: readonly string[] | null): boolean {
  if (resourceMode !== RESOURCE_MODE_IMPORT && !productRequiresImport(gameId)) return true;
  const compatibility = item.offlineCompatibility;
  const gameData = item.gameData;
  if (!isRecord(compatibility) || !isRecord(gameData)) return false;
  const runtimeCompatibility = compatibility.runtimeCompatibility;
  const languages = compatibility.languages;
  const requiredShared = compatibility.requiredShared;
  const expectedShared = importSharedTargets(gameId);
  return isRecord(runtimeCompatibility) && isRecord(languages) &&
    compatibility.schema === "eagler-touhou/offline-game-pack/1" &&
    runtimeCompatibility.protocol === HOST_PROTOCOL &&
    runtimeCompatibility.dataLayout === gameData.layout &&
    runtimeCompatibility.versionSource === "offline-pack" &&
    Array.isArray(requiredShared) &&
    (expectedShared.every(target => requiredShared.includes(target)) || (gameId === "th128" && requiredShared.length === 0)) &&
    languages.source === "offline-pack" &&
    Array.isArray(languages.baseline) && (localBaseline
      ? languages.baseline.length === localBaseline.length && localBaseline.every(id => (languages.baseline as unknown[]).includes(id))
      : languages.baseline.includes("ja"));
}

function validHostRuntimeFeatures(value: unknown): value is HostRuntimeFeatures | undefined {
  if (value == null) return true;
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, item]) => isHostRuntimeFeatureId(key) && typeof item === "boolean");
}

function validGameFields(gameId: string, value: unknown, resourceMode: ResourceMode): value is SiteGameManifest {
  if (!isGameId(gameId) || !isRecord(value) || typeof value.runtime !== "string" || !value.runtime) return false;
  if (value.gameDataImportOnly !== undefined && typeof value.gameDataImportOnly !== 'boolean') return false;
  const music = value.music;
  const gameData = value.gameData;
  if (!isRecord(music) || !validMidiManifest(music.midi) || !isRecord(gameData)) return false;
  const product = PRODUCT_GAMES[gameId];
  const localBaseline = "localLanguageOptions" in product ? product.localLanguageOptions.map(option => option.id) : null;
  if (localBaseline && productRequiresImport(gameId) && gameData.source != null) return false;
  // Multiplayer support is a product capability ceiling, not a requirement
  // that every deployment publish the multiplayer Runtime. A deployment may
  // deliberately withhold one title's MP build while keeping the ordinary
  // game available; Launcher availability is derived from this Host field.
  if (gameId === "th128" && value.multiplayerRuntime != null && !th128MultiplayerPreviewGeneration(value.multiplayerRuntime)) return false;
  if (value.multiplayerRuntime != null &&
      (typeof value.multiplayerRuntime !== "string" || !value.multiplayerRuntime ||
       !("multiplayerRuntime" in product))) return false;
  const split = value.th075MultiplayerAssets;
  if (split !== undefined && (gameId !== "th075" || resourceMode === RESOURCE_MODE_IMPORT || !value.multiplayerRuntime ||
      !isRecord(split) || typeof split.path !== "string" || typeof split.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(split.sha256) || !/^\/?(?:[a-zA-Z0-9_-]+\/)+[a-f0-9]{64}\.json$/.test(split.path) ||
      !split.path.endsWith("/" + split.sha256 + ".json"))) return false;
  const expectedDataPath = product.package.dataTarget.slice(1);
  const packagePointer = value.package;
  if (productRequiresImport(gameId) &&
      (packagePointer != null || gameData.source != null || (isRecord(music.ogg) && music.ogg.base != null))) return false;
  const validExternalPackage = resourceMode !== RESOURCE_MODE_EXTERNAL || productRequiresImport(gameId) ||
    (isRecord(packagePointer) && typeof packagePointer.revision === "string" && /^[a-f0-9]{16}$/i.test(packagePointer.revision) &&
      typeof packagePointer.descriptor === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*\.package\.json$/i.test(packagePointer.descriptor));
  return typeof gameData.version === "string" && SHA256_VERSION.test(gameData.version) &&
    typeof gameData.layout === "string" && SHA256_VERSION.test(gameData.layout) &&
    (gameData.path === expectedDataPath || gameId === 'th075' && gameData.path === 'th075.data' || legacyPreloadPath(gameId, gameData.path)) &&
    Number.isSafeInteger(gameData.bytes) && Number(gameData.bytes) > 0 &&
    typeof gameData.sha256 === "string" && SHA256.test(gameData.sha256) &&
    validExternalPackage && validHostRuntimeFeatures(value.features) && validOggManifest(music.ogg, gameId) &&
    validLanguageCatalogs(value, localBaseline, gameId) &&
    validOfflineCompatibility(value, resourceMode, gameId, localBaseline);
}

function validGame(gameId: string, value: unknown, resourceMode: ResourceMode): value is SiteGameManifest {
  // The TH128 publication names a package while still forbidding direct DATA and music URLs.
  if (gameId !== "th128" || !isRecord(value) || value.package == null) return validGameFields(gameId, value, resourceMode);
  const pointer = value.package;
  return resourceMode !== RESOURCE_MODE_IMPORT && isRecord(pointer) &&
    typeof pointer.revision === "string" && /^[a-f0-9]{16}$/i.test(pointer.revision) &&
    typeof pointer.descriptor === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*\.package\.json$/i.test(pointer.descriptor) &&
    validGameFields(gameId, {...value, package: undefined}, resourceMode);
}

function validOptionalUrl(value: unknown, protocols: ReadonlySet<string>): value is string | null | undefined {
  if (value == null) return true;
  if (typeof value !== "string" || !value) return false;
  try { return protocols.has(new URL(value).protocol); }
  catch { return false; }
}

export function validateSiteManifest(value: unknown): SiteManifest {
  if (!isRecord(value) || value.schema !== SITE_MANIFEST_SCHEMA || value.protocol !== HOST_PROTOCOL ||
      typeof value.profile !== "string" || !value.profile || !isRecord(value.shared) || !isRecord(value.games)) {
    throw new Error("invalid Site Manifest");
  }
  if (value.shared.testBuild !== undefined && typeof value.shared.testBuild !== "boolean") {
    throw new Error("invalid Site Manifest testBuild flag");
  }
  const resourceMode = normalizeResourceMode(value.shared.resourceMode);
  if (!resourceMode) throw new Error("invalid Site Manifest resource mode");
  if (value.shared.gameDataImportOnly !== undefined && typeof value.shared.gameDataImportOnly !== 'boolean') {
    throw new Error('invalid Site Manifest gameDataImportOnly flag');
  }
  if (resourceMode === RESOURCE_MODE_HOSTED &&
      (typeof value.shared.vanillaFont !== "string" || typeof value.shared.unicodeFont !== "string")) {
    throw new Error("hosted Site Manifest is missing shared fonts");
  }
  if (resourceMode !== RESOURCE_MODE_HOSTED &&
      (value.shared.vanillaFont != null || value.shared.unicodeFont != null)) {
    throw new Error(`${resourceMode} Site Manifest must not publish shared font URLs`);
  }
  const fallback = value.shared.gameDataFallback;
  if (fallback != null && (!isRecord(fallback) || typeof fallback.url !== "string" ||
      !validOptionalUrl(fallback.url, new Set(["https:"])) ||
      (fallback.hint != null && typeof fallback.hint !== "string"))) {
    throw new Error("invalid Site Manifest gameDataFallback");
  }
  if (!validOptionalUrl(value.shared.netplayRelay, new Set(["ws:", "wss:"]))) {
    throw new Error("invalid Site Manifest netplayRelay");
  }
  if (value.shared.netplayRelayFallbacks != null &&
      (!Array.isArray(value.shared.netplayRelayFallbacks) ||
       value.shared.netplayRelayFallbacks.length > 3 ||
       value.shared.netplayRelayFallbacks.some(url => typeof url !== 'string' || !url ||
         !validOptionalUrl(url, new Set(['ws:', 'wss:']))) || !value.shared.netplayRelay)) {
    throw new Error('invalid Site Manifest netplayRelayFallbacks');
  }
  if (!validOptionalUrl(value.shared.netplayTelemetry, new Set(["http:", "https:"]))) {
    throw new Error("invalid Site Manifest netplayTelemetry");
  }
  if (value.shared.runtimeManifest != null && value.shared.runtimeManifest !== RUNTIME_MANIFEST_FILE) {
    throw new Error("invalid Site Manifest Runtime pointer");
  }
  if (value.shared.runtimeManifest === RUNTIME_MANIFEST_FILE) {
    for (const [id, game] of Object.entries(value.games)) {
      if (!isGameId(id) || !isRecord(game)) throw new Error("invalid Site Manifest game");
      const product = PRODUCT_GAMES[id];
      for (const field of ["runtime", "multiplayerRuntime"] as const) {
        if (game[field] == null) continue;
        if (typeof game[field] !== "string") throw new Error("invalid Host Runtime URL");
        const url = new URL(game[field], "https://runtime.invalid/");
        const path = parseRuntimeGenerationPath(url.pathname.slice(1));
        if (url.origin !== "https://runtime.invalid" || !path || url.searchParams.has("v")) {
          throw new Error("Host Runtime URL must name an immutable generation");
        }
        const expected = field === "runtime" ? product.runtime
          : "multiplayerRuntime" in product ? product.multiplayerRuntime : undefined;
        // TH09 used separate directories before both modes shared one program.
        const split = field === "multiplayerRuntime" && expected === product.runtime &&
          path.root === `runtime/${id}/multiplayer/` && path.file === `${id}.html`;
        if (!split && "./" + path.root + path.file !== expected) {
          throw new Error(`${id} ${field}: Runtime entry does not match the product`);
        }
      }
    }
  }
  const games = value.games;
  for (const [game, entry] of Object.entries(games)) {
    if (!isRecord(entry)) continue;
    if (entry.th128LanguagePacks !== undefined) {
      const packs = entry.th128LanguagePacks;
      const validPack = (path: unknown) => typeof path === 'string' &&
        /^games\/th128\/languages\/[a-f0-9]{16}\/language\.package\.json$/.test(path);
      if (game !== 'th128' || !isRecord(packs) || !isRecord(packs.normal) || !validPack(packs.normal.ja) ||
          Object.entries(packs.normal).some(([locale, path]) => !['ja', 'lang_zh-hans', 'lang_en'].includes(locale) || !validPack(path)) ||
          (packs.multiplayer !== undefined && !validPack(packs.multiplayer))) {
        throw new Error("invalid TH128 cloud language publication");
      }
    }
  }
  const actualGames = Object.keys(games).sort();
  if (!actualGames.length || actualGames.some(game => !isGameId(game)) ||
      actualGames.some(game => !validGame(game, games[game], resourceMode))) {
    throw new Error("invalid Site Manifest games");
  }
  return {
    ...value,
    schema: SITE_MANIFEST_SCHEMA,
    protocol: HOST_PROTOCOL,
    profile: value.profile,
    shared: { ...value.shared, resourceMode } as SiteManifestShared,
    games: games as Partial<Record<GameId, SiteGameManifest>>,
  };
}
