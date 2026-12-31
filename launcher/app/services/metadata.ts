import {th128Languages} from './th128-cloud-language';
import {legacyPreloadGameData} from '../../src/contracts/legacy-preload.mts';
import {loadGameVersion, descriptorGameVersion} from "../../package/game-version.mjs";
import {loadRemoteMetadata} from '../../src/launcher/remote-metadata.mts';
import {canonicalRuntimePayload, parseRuntimeGenerationPath, RUNTIME_MANIFEST_FILE, RUNTIME_PROTOCOL,
  validateRuntimeManifest} from '../../src/contracts/runtime-generations.mts';
import {sha256Hex} from '../../src/launcher/sha256.mts';
import {createLocalProductManifest, PRODUCT_IDS, PRODUCT_GAMES, gameIdForProduct,
  isMultiplayerProductId, productEnabledForBuild, languagePriority,
  productRequiresImport, type GameId, type ProductId} from '../../src/contracts/product-catalog.mts';
import {isLegacyTh13Publication, type SiteManifest} from '../../src/contracts/site-manifest.mts';
import type {ReleaseCatalog} from '../../src/contracts/release-catalog.mts';
import type {InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import {readCurrentPackageGeneration} from '../../package/package-store.mjs';
import {runtimeOggFileIds} from './game-music-selection';
import {originalResourcesRequireImport} from '../../src/contracts/resource-mode.mts';
import {buildLanguageCatalog} from '../../src/launcher/language-catalog.mts';
import {loadOfflineLanguageIndex} from '../../src/launcher/offline-language-index.mts';
import type {SettingsContext} from '../models/game-settings';
import {th128InstalledEditions} from '../../src/launcher/th128-managed-package.mts';
import {th128RoomAvailable} from './runtime-entry-authority';
import {storyLanguages} from '../../../common/contracts/th03/story-languages.mjs';
const th03RoomLanguages = storyLanguages.map(({id, title}) => ({id, title, pack: null}));
// This single-player program predates touch panel messages. Its package can be updated independently.
const keyboardOnlyTh13 = '3b871713dbe2c720ff77b8140aeacfb92565b99a9d6d76b46ab9f5562f2ed554';

export interface MetadataSnapshot {
  phase: 'idle' | 'loading' | 'ready';
  siteManifest: SiteManifest | null;
  releaseCatalog: ReleaseCatalog | null;
  installed: ReadonlyMap<GameId, InstalledPackageGeneration>;
  installedChecked: ReadonlySet<GameId>;
  beautyInstalled: ReadonlySet<GameId>;
  products: readonly ProductId[];
  metadataErrors: readonly unknown[];
  siteManifestError: unknown | null;
  releaseCatalogError: unknown | null;
}
function hasPublishedGameData({siteManifest, releaseCatalog}: Pick<MetadataSnapshot, 'siteManifest' | 'releaseCatalog'>, game: GameId) {
  const publication = releaseCatalog?.games[game];
  if (!publication) return false;
  if (game !== 'th128') return true;
  const pointer = siteManifest?.games[game]?.package;
  return !!pointer && typeof pointer === 'object' && 'revision' in pointer && pointer.revision === publication.revision;
}
/** An import-only catalog entry can still have a package on an external host. */
export function requiresLocalGameData(snapshot: Pick<MetadataSnapshot, 'siteManifest' | 'releaseCatalog'>, game: GameId): boolean {
  return originalResourcesRequireImport(snapshot.siteManifest, game) ||
    (productRequiresImport(game) && !hasPublishedGameData(snapshot, game));
}
export function installedGamePlayable(generation: InstalledPackageGeneration | null | undefined, _host: SiteManifest | null) {
  return !!generation;
}
/** Only data that acquisition can commit to the Package Store belongs in the download queue. */
export function canInstallGameData({siteManifest, releaseCatalog}: Pick<MetadataSnapshot, 'siteManifest' | 'releaseCatalog'>, game: GameId): boolean {
  const mode = siteManifest?.shared.resourceMode;
  return !!siteManifest && !originalResourcesRequireImport(siteManifest, game) && (hasPublishedGameData({siteManifest, releaseCatalog}, game) ||
    !!siteManifest?.games[game]?.gameData.source && PRODUCT_GAMES[game].dataProvider === 'retail-memory' &&
      (siteManifest.profile === 'web-development' || mode !== 'external' && !productRequiresImport(game)));
}
/** Older hosted runtimes may already carry the DATA through their own preload. */
export function hasBundledGameData({siteManifest,releaseCatalog}: Pick<MetadataSnapshot, 'siteManifest' | 'releaseCatalog'>, game: GameId): boolean {
  const hosted=siteManifest?.games[game];
  return !!hosted && siteManifest?.shared.resourceMode==='hosted' && !releaseCatalog?.games[game] &&
    legacyPreloadGameData(game,hosted.gameData) && !hosted.gameData.source && !productRequiresImport(game);
}
export interface MetadataServiceOptions {
  onNewerMetadata?: () => void;
  /** Deployment document/root URL, not a selected client route. */
  baseUrl: string;
  fetchImpl?: typeof fetch;
  storage: Storage | null;
  getGameVersion?: (game: GameId) => "original" | "beauty";
  indexedDBFactory?: IDBFactory;
  translate: (locale: string, key: string, params?: Record<string, string | number>) => string;
  webAudioAvailable: boolean;
  webMidiAvailable: boolean;
  mobile: boolean;
  testBuild?: boolean;
  locale?: () => string;
}

/** Read-only metadata owner. Installation, migration and garbage collection remain
 * with the package owner. Construction performs no network or storage work. */
export function createMetadataService(options: MetadataServiceOptions) {
  const local = createLocalProductManifest();
  const base = new URL(options.baseUrl);
  const testBuild = options.testBuild ?? base.searchParams.has('test');
  const listeners = new Set<() => void>();
  const controllers = new Set<AbortController>();
  const reads = new Map<GameId, number>();
  let disposed = false;
  let initialization: Promise<void> | null = null;
  let snapshot: MetadataSnapshot = Object.freeze({phase: 'idle', siteManifest: null,
    releaseCatalog: null, installed: new Map(), installedChecked: new Set<GameId>(), beautyInstalled: new Set<GameId>(),
    products: availableProducts(null), metadataErrors: [], siteManifestError: null, releaseCatalogError: null});

  function availableProducts(host: SiteManifest | null): readonly ProductId[] {
    const products = PRODUCT_IDS.filter(product => {
      if (!productEnabledForBuild(product, testBuild || host?.shared.testBuild === true)) return false;
      if (product === 'th128mp') return th128RoomAvailable(host, base.href);
      if (!host) return true;
      const game = host.games[gameIdForProduct(product)];
      if (!game) return false;
      return !isMultiplayerProductId(product) ||
        (typeof game.multiplayerRuntime === 'string' && game.multiplayerRuntime.length > 0);
    });
    return Object.freeze(products);
  }
  function publish(patch: Partial<MetadataSnapshot>) {
    if (disposed) return;
    snapshot = Object.freeze({...snapshot, ...patch});
    for (const listener of listeners) listener();
  }
  async function refreshInstalled(game?: GameId): Promise<void> {
    if (disposed) return;
    const games = game ? [game] : Object.keys(PRODUCT_GAMES) as GameId[];
    await Promise.all(games.map(async id => {
      const version = (reads.get(id) ?? 0) + 1;
      reads.set(id, version);
      const gameVersion = options.getGameVersion?.(id) ?? loadGameVersion(options.storage, id);
      try {
        const result = await readCurrentPackageGeneration(id, {indexedDBFactory: options.indexedDBFactory, gameVersion});
        if (disposed || reads.get(id) !== version || gameVersion !== (options.getGameVersion?.(id) ?? loadGameVersion(options.storage, id))) return;
        const installed = new Map(snapshot.installed);
        if (result.generation) installed.set(id, result.generation);
        else installed.delete(id);
        publish({installed, installedChecked: new Set(snapshot.installedChecked).add(id)});
        // Optional availability must not hold up selected-package hydration.
        const beauty = gameVersion === 'beauty' ? Promise.resolve(result) : readCurrentPackageGeneration(id, {indexedDBFactory: options.indexedDBFactory, gameVersion: 'beauty'});
        void beauty.then(value => {
          if (disposed || reads.get(id) !== version) return;
          if (snapshot.beautyInstalled.has(id) === !!value.generation) return;
          const beautyInstalled = new Set(snapshot.beautyInstalled);
          if (value.generation) beautyInstalled.add(id); else beautyInstalled.delete(id);
          publish({beautyInstalled});
        }).catch(() => {});
      } catch {
        // A failed hint read must not erase a usable previous snapshot. Launch
        // still reads the authoritative store again before using package data.
        if (reads.get(id) === version && !snapshot.installedChecked.has(id))
          publish({installedChecked: new Set(snapshot.installedChecked).add(id)});
      }
    }));
  }
  async function fetchMetadata<T>(file: string | URL, read: (response: Response) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await (options.fetchImpl ?? fetch)(new URL(file, base), {
        cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      return await read(response);
    } catch (error) {
      if (controller.signal.aborted && !disposed) {
        throw new Error(options.translate(options.locale?.() ?? 'zh', 'runtime.requestTimeoutDetail', {path: String(file), seconds: 12}));
      }
      throw error;
    } finally {
      clearTimeout(timer);
      controllers.delete(controller);
    }
  }
  const fetchJson = (file: string): Promise<unknown> => fetchMetadata(file, response => response.json());

  async function restoreBuiltinThprac(site: SiteManifest) {
    if (!(testBuild || site.shared.testBuild) || site.shared.runtimeManifest !== RUNTIME_MANIFEST_FILE) return;
    const mount = new URL('.', base);
    const candidates = (['th13', 'th16'] as const).flatMap(id => {
      const game = site.games[id];
      if (game?.features?.thprac !== false || (id === 'th13' && !isLegacyTh13Publication(site))) return [];
      const url = new URL(game.runtime, mount);
      if (url.origin !== mount.origin || !url.pathname.startsWith(mount.pathname)) return [];
      const entry = parseRuntimeGenerationPath(url.pathname.slice(mount.pathname.length));
      if (entry?.root !== `runtime/${id}/` || entry.file !== `${id}.html`) return [];
      return [{id, game, url, entry}];
    });
    if (!candidates.length) return;
    const catalog = validateRuntimeManifest(await fetchJson(RUNTIME_MANIFEST_FILE));
    const checks = await Promise.allSettled(candidates.map(async ({id, game, url, entry}) => {
      const group = catalog.groups.find(candidate => candidate.root === entry.root);
      const generation = group && [group.current, ...group.previous].find(candidate => candidate.generation === entry.generation);
      const manifest = generation?.files.find(file => file.path === 'manifest.json');
      if (!generation || generation.entry !== entry.file || !manifest || manifest.bytes > 65536 ||
          await sha256Hex(new TextEncoder().encode(canonicalRuntimePayload(generation.entry, generation.files))) !== entry.generation) return;
      const bytes = await fetchMetadata(new URL('manifest.json', url), response => response.arrayBuffer());
      if (bytes.byteLength !== manifest.bytes || await sha256Hex(bytes) !== manifest.sha256) return;
      const declaration = JSON.parse(new TextDecoder().decode(bytes));
      if (declaration?.game !== id || declaration.protocol !== RUNTIME_PROTOCOL || declaration.features?.thprac !== true ||
          declaration.features.multiplayer || declaration.variant === 'multiplayer' || declaration.profile === 'multiplayer' ||
          (declaration.product != null && declaration.product !== id)) return;
      return [id, {...game, features: {...game.features, thprac: true}}] as const;
    }));
    const verified = checks.flatMap(check => check.status === 'fulfilled' && check.value ? [check.value] : []);
    if (verified.length && snapshot.siteManifest === site) {
      publish({siteManifest: {...site, games: {...site.games, ...Object.fromEntries(verified)}}});
    }
  }

  function initialize(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (initialization) return initialization;
    publish({phase: 'loading', metadataErrors: []});
    // Local package availability never waits for either network request, and a
    // slow/unavailable IndexedDB cannot hold remote metadata initialization.
    void refreshInstalled();
    initialization = loadRemoteMetadata(fetchJson, options.onNewerMetadata).then(async result => {
      if (disposed) return;
      const siteManifest = result.siteManifest.ok ? result.siteManifest.value : snapshot.siteManifest;
      const releaseCatalog = result.releaseCatalog.ok ? result.releaseCatalog.value : snapshot.releaseCatalog;
      const metadataErrors: unknown[] = [];
      if (!result.siteManifest.ok) metadataErrors.push(result.siteManifest.error);
      if (!result.releaseCatalog.ok) metadataErrors.push(result.releaseCatalog.error);
      publish({phase: 'ready', siteManifest, releaseCatalog, products: availableProducts(siteManifest), metadataErrors,
        siteManifestError: result.siteManifest.ok ? null : result.siteManifest.error,
        releaseCatalogError: result.releaseCatalog.ok ? null : result.releaseCatalog.error});
      if (result.siteManifest.ok) await restoreBuiltinThprac(result.siteManifest.value).catch(() => {});
    }).finally(() => {initialization = null;});
    return initialization;
  }
  function settingsContext(productId: ProductId, locale: string): SettingsContext {
    const gameId = gameIdForProduct(productId);
    const product = PRODUCT_GAMES[gameId];
    const hostGame = snapshot.siteManifest?.games[gameId];
    const game = hostGame ?? local.games[gameId];
    const generation = snapshot.installed.get(gameId) ?? null;
    const music = hostGame?.music;
    const builtinLanguages='builtinLanguages' in product?product.builtinLanguages:[];
    const importServer = productRequiresImport(gameId);
    // A product with a fixed import catalog mounts its own game language.
    const importLanguages = importServer && 'localLanguageOptions' in product ? product.localLanguageOptions : null;
    const installedEditions = gameId === 'th128' ? th128InstalledEditions(generation) : [];
    const hasTh128OnlinePackage = gameId === 'th128' && !requiresLocalGameData(snapshot, gameId);
    const publishedLocales = hasTh128OnlinePackage ? snapshot.releaseCatalog?.games.th128?.locales : undefined;
    const japanese = {id: 'ja', title: '日本語', pack: null};
    const english = {id: 'lang_en', title: 'English (thcrap)', pack: null};
    const cloudLanguages = gameId === 'th128' ? hostGame?.th128LanguagePacks : undefined;
    const packagedLanguages = cloudLanguages
      ? (productId === 'th128mp' ? ['lang_zh-hans'] : Object.keys(th128Languages).filter(
        id => Object.hasOwn(cloudLanguages.normal, id))).map(id => ({id, title: th128Languages[id as keyof typeof th128Languages], pack: null}))
      : Array.isArray(publishedLocales) && publishedLocales.includes('lang_zh-hans') && publishedLocales.includes('ja')
      ? [japanese, {id: 'lang_zh-hans', title: '简体中文（thcrap）', pack: null},
        ...(publishedLocales.includes('lang_en') ? [english] : [])]
      : installedEditions.length ? installedEditions.map(({id, title}) => ({id, title:title || th128Languages[id as keyof typeof th128Languages], pack:null}))
        : hasTh128OnlinePackage ? [japanese] : importLanguages;
    return {
      productId, uiLocale: locale, hostFeatures: hostGame?.features,
      practiceKeyboardOnly: productId === 'th13' && !!hostGame &&
        parseRuntimeGenerationPath(hostGame.runtime.split('?')[0])?.generation === keyboardOnlyTh13,
      beautyInstalled: snapshot.beautyInstalled.has(gameId),
      languages: productId === 'th03mp' ? buildLanguageCatalog({
        languageOptions: th03RoomLanguages,
        translate: key => options.translate(locale, key), priority: languagePriority,
      }) : packagedLanguages?.map(entry => ({...entry})) ?? buildLanguageCatalog({
        languageOptions: game?.languageOptions, legacyLanguages: hostGame?.languages,
        offlineEntries: [...builtinLanguages,...loadOfflineLanguageIndex(options.storage, gameId)], generation,
        translate: key => options.translate(locale, key), priority: languagePriority,
      }),
      musicAvailability: {
        audio: options.webAudioAvailable,
        embeddedOgg: 'embeddedOgg' in PRODUCT_GAMES[gameId].musicRuntime && PRODUCT_GAMES[gameId].musicRuntime.embeddedOgg === true,
        midiAvailable: PRODUCT_GAMES[gameId].musicCapabilities.midi && music?.midi?.supported !== false,
        importServer: originalResourcesRequireImport(snapshot.siteManifest, gameId),
        publishedOggCapable: Boolean(music?.ogg || music?.wav),
        remoteOggAdvertised: Boolean(music?.ogg),
        remoteRevision: snapshot.releaseCatalog?.games?.[gameId]?.revision ?? null,
        installed: generation ? {revision: generation.descriptor.revision,
          oggFileIds: runtimeOggFileIds(generation.descriptor, productId), files: generation.files} : null,
      },
      webMidiAvailable: options.webMidiAvailable, mobile: options.mobile,
    };
  }
  return {
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    getSnapshot: () => snapshot,
    initialize, refreshInstalled, settingsContext,
    /** Display hint from the canonical deferred migration/read owner. Launch
     * still rereads Package Store and never treats this map as DATA authority. */
    acceptInstalledHint(game: GameId, generation: InstalledPackageGeneration) {
      if (disposed || descriptorGameVersion(generation.descriptor) !== (options.getGameVersion?.(game) ?? loadGameVersion(options.storage, game))) return;
      if (generation.game !== game) throw new Error('Package hint game mismatch');
      const installed = new Map(snapshot.installed); installed.set(game, generation);
      const beautyInstalled = new Set(snapshot.beautyInstalled);
      if (descriptorGameVersion(generation.descriptor) === 'beauty') beautyInstalled.add(game);
      publish({installed, beautyInstalled});
    },
    dispose() {
      disposed = true;
      for (const controller of controllers) controller.abort();
      controllers.clear(); listeners.clear();
    },
  };
}
export type MetadataService = ReturnType<typeof createMetadataService>;
