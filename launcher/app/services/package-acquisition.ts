import {requiresLocalGameData} from './metadata';
import {downloadFailureDetail} from './network-failure';
import {th128RoomAvailable} from './runtime-entry-authority';
import {normalizeGameVersion,descriptorGameVersion} from "../../package/game-version.mjs";
import {readRemoteReleaseCatalog} from '../../src/launcher/remote-metadata.mts';
import type {GameVersion} from "../../src/contracts/package-read-models.mts";
import {PACKAGE_DESCRIPTOR_SCHEMA} from '../../package/package-descriptor.mjs';
import {fetchPublishedPackage, installPublishedPackage, repairInstalledPackage} from '../../package/package-launcher.mjs';
import {fetchPackageFile, installPackageFromAcquisition, installParsedPackageZip, type PackageInstallTotalsListener} from '../../package/package-installer.mjs';
import {parsePackageZip} from '../../package/package-zip.mjs';
import {readCurrentPackageGeneration, readPackageObject, packageObjectMatches, verifyPackageObject, reuseVerifiedPackageObjects, garbageCollectPackageStore} from '../../package/package-store.mjs';
import {adaptLegacyGamePackToPackage} from '../../compat/legacy-package-adapter.mjs';
import {isLegacyPreloadPackage, readPreloadOriginalFiles, splitPreloadPackage} from '../../compat/preload-original-files.mjs';
import {legacyPreloadPath} from '../../src/contracts/legacy-preload.mts';
import {parseStoredGameDataPack} from '../../compat/legacy-game-pack.mjs';
import {HOST_PROTOCOL, PRODUCT_GAMES, gameIdForProduct, isMultiplayerProductId, productEnabledForBuild,
  productRequiresImport, type GameId, type ProductId} from '../../src/contracts/product-catalog.mts';
import type {SiteManifest, SiteGameData} from '../../src/contracts/site-manifest.mts';
import {RELEASE_CATALOG_FILE, type ReleaseCatalog} from '../../src/contracts/release-catalog.mts';
import type {CurrentPackageGeneration, InstalledPackageGeneration, PackageDescriptor, InstalledPackageResult} from '../../src/contracts/package-read-models.mts';
import type {MusicMode} from '../../src/launcher/game-preferences.mts';
import {th128MountedLanguage} from '../../src/launcher/th128-managed-package.mts';
import type {TransferPresentation} from '../../src/launcher/app-types.mts';
import {createRawDataImportPackageDescriptor, rawDataImportHashMatches, rawDataImportMatchesFileName, rawDataImportSizeMatches} from '../../src/launcher/raw-data-import.mts';
import {replaceTh128RetailLanguage, retailRequiredFiles, retailFontTargets, retailSupplementalTargets} from '../../src/launcher/retail-package.mjs';
import type {RetailInput} from './retail-package';
import {sha256Hex} from '../../src/launcher/sha256.mts';
import {LANGUAGE_PACK_CACHE, languagePackCacheKey} from '../../src/launcher/offline-language-index.mts';
import type {Translate} from '../i18n';
import {GameDataAcquisitionError} from './game-data-acquisition';
import {runtimeOggFileIds} from './game-music-selection';
import {originalResourcesRequireImport, originalResourceFileIds} from '../../src/contracts/resource-mode.mts';
import type {PreparationNetwork} from './preparation-network';
import type {RetailPackage, RetailTrack} from '../../src/launcher/retail-package.mjs';
import {isTh075Resources} from '../../package/th075-resources.mjs';

export interface OriginalMusicProgress {
  generation: InstalledPackageGeneration | null;
  name: string;
  completed: number;
  total: number;
  done: boolean;
  error: string | null;
}
export interface OriginalMusicTask {
  done: Promise<void>;
  getSnapshot(): OriginalMusicProgress;
  subscribe(listener: () => void): () => void;
  waitFor(ids: readonly string[], signal?: AbortSignal): Promise<InstalledPackageGeneration>;
}

export interface PreparationMetadataSnapshot {
  siteManifest: SiteManifest | null;
  releaseCatalog: ReleaseCatalog | null;
  metadataErrors?: unknown;
  releaseCatalogError?: unknown;
}
export interface PreparationMetadata {
  getSnapshot(): PreparationMetadataSnapshot;
  initialize(): Promise<unknown>;
  refreshInstalled?(game?: GameId): Promise<unknown>;
}
export interface PreparationProgress {
  stage: 'package' | 'language' | 'music';
  message: string;
  completed?: number;
  total?: number;
  loaded?: number;
  totalBytes?: number;
  /** Original transfer presentation, separate from player-status prose. */
  presentation?: TransferPresentation;
  completion?: 'language' | 'local-music';
  failure?: {kind: 'language'; label: string; reason: string};
}
export interface AcquisitionRequest {
  /** Room entry owns update decisions before pinning the native generation. */
  updateBeforePrepare?: boolean;
  productId: ProductId;
  gameVersion?: GameVersion;
  music: MusicMode;
  language: string;
  replay?: boolean;
  signal?: AbortSignal;
  /** A cancelled optional update returns to current; a cancelled launch does
   * not. Hosts must not conflate these two original cancellation intents. */
  updateSignal?: AbortSignal;
  /** Foreground update only; selection/cancellation policy stays with root. */
  onUpdateActivity?(active: boolean): void;
  /** Ordinary foreground Package/development download, not metadata or import. */
  onAcquisitionActivity?(active: boolean): void;
  /** An independent task can own the Package network progress instead of the player. */
  packageFetch?: typeof fetch;
  onPackageTotals?: PackageInstallTotalsListener;
  onProgress?(progress: PreparationProgress): void;
  onWarning?(message: string): void;
  onUpdateReady?(): void;
  decideUpdate?(input: {message: string; confirmText: string; secondaryText: string; cancelText: string}): Promise<'confirm' | 'secondary' | 'cancel'>;
}
export type PackageAcquisitionResult =
  | {kind: 'managed'; generation: InstalledPackageGeneration; deferredUpdate: CurrentPackageGeneration | null}
  | {kind: 'direct-preload'; host: SiteManifest; entry: string; gameData: SiteGameData};
export interface PackageAcquisitionDependencies {
  readCurrent: typeof readCurrentPackageGeneration;
  installPublished: typeof installPublishedPackage;
  repairInstalled: typeof repairInstalledPackage;
  installAcquired: typeof installPackageFromAcquisition;
  installZip: typeof installParsedPackageZip;
  parseZip: typeof parsePackageZip;
  parseLegacy: typeof parseStoredGameDataPack;
  hash: typeof sha256Hex;
}
export function checkPreparationAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError');
}
export const preparationErrorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const isOgg = (music: MusicMode) => music === 'ogg-stream' || music === 'ogg-full' || music === 'ogg-akyu';
const isNativePC98 = (game: GameId) => game === 'th02' || game === 'th03' || game === 'th04';
const isPC98 = (game: GameId) => game === 'th01' || isNativePC98(game);
const incompatiblePC98 = (game: GameId, descriptor: PackageDescriptor) => isNativePC98(game) &&
  (descriptor.runtimeRequirement?.dataLayout !== PRODUCT_GAMES[game].dataLayout || !!descriptor.components?.['pc98-manifest']);
function requiredShared(game: GameId) {const product = PRODUCT_GAMES[game]; return 'requiredShared' in product ? product.requiredShared : [];}

/** Main app 3887–3978, 3980–4110, 5678–5953. Canonical Package Store and
 * installer remain sole mutation owners; this adapter does not invent a store,
 * a descriptor policy, or permission for an imported executable Runtime. */
export function createPackageAcquisition({metadata, baseUrl, translate: t, fetchImpl = globalThis.fetch, onNewerMetadata,
  network, dependencies, getGameLanguage = () => 'ja', getGameVersion = () => "original", indexedDBAvailable = () => !!globalThis.indexedDB?.open, requestPersistence, onOriginalMusicFailure, testBuild = new URL(baseUrl).searchParams.has('test')}: {
  getGameLanguage?: (game: GameId) => string;
  getGameVersion?: (game: GameId) => GameVersion;
  metadata: PreparationMetadata;
  baseUrl: string;
  translate: Translate;
  fetchImpl?: typeof fetch;
  network?: PreparationNetwork;
  dependencies?: Partial<PackageAcquisitionDependencies>;
  indexedDBAvailable?: () => boolean;
  /** Optional browser eviction-policy hint, never awaited by import success. */
  requestPersistence?: () => Promise<unknown>;
  onOriginalMusicFailure?(game: GameId, reason: string): void;
  onNewerMetadata?: () => void;
  testBuild?: boolean;
}) {
  const deps: PackageAcquisitionDependencies = {readCurrent: readCurrentPackageGeneration, installPublished: installPublishedPackage,
    repairInstalled: repairInstalledPackage,
    installAcquired: installPackageFromAcquisition, installZip: installParsedPackageZip, parseZip: parsePackageZip,
    parseLegacy: parseStoredGameDataPack, hash: sha256Hex, ...dependencies};
  const catalogUrl = new URL(RELEASE_CATALOG_FILE, baseUrl).href;
  let beautyCatalog: ReleaseCatalog | null = null;
  const getCatalogUrl = (version: GameVersion = 'original') => version === 'beauty'
    ? new URL('beauty/final/release-catalog.json', baseUrl).href : catalogUrl;
  async function getPublication(version: GameVersion = 'original', signal?: AbortSignal) {
    const {siteManifest, releaseCatalog} = metadata.getSnapshot();
    if (siteManifest?.shared.resourceMode === 'import') return {catalog: null, catalogUrl: getCatalogUrl(version)};
    if (version === 'original') return {catalog: releaseCatalog, catalogUrl};
    if (!beautyCatalog) {
      const response = await fetchImpl(getCatalogUrl(version), {cache: 'no-store', signal});
      if (!response.ok) throw new Error(`美化版资源目录不可用：HTTP ${response.status}`);
      const parsed = readRemoteReleaseCatalog(await response.json(), onNewerMetadata);
      checkPreparationAbort(signal); beautyCatalog = parsed;
    }
    return {catalog: beautyCatalog, catalogUrl: getCatalogUrl(version)};
  }
  const readCurrent: typeof readCurrentPackageGeneration = (game, options = {}) =>
    deps.readCurrent(game, {...options, gameVersion: options.gameVersion ?? getGameVersion(game as GameId)});
  const legacyTh075Publication = (generation:InstalledPackageGeneration) => isTh075Resources(generation) &&
    metadata.getSnapshot().siteManifest?.games.th075?.gameData.path === 'th075.data';
  const installPublished: typeof installPublishedPackage = (game, options) => {
    const gameVersion = options.gameVersion ?? getGameVersion(game as GameId);
    if (gameVersion !== 'original' || !isPC98(game as GameId)) return deps.installPublished(game, {...options, gameVersion});
    const hosted = metadata.getSnapshot().siteManifest?.games[game as GameId]?.gameData;
    return deps.installPublished(game, {...options, gameVersion, validatePublication: descriptor => {
      const requirement = descriptor.runtimeRequirement;
      const data = requirement && descriptor.files[requirement.dataFile];
      if (requirement?.protocol !== HOST_PROTOCOL || requirement.target !== game ||
          incompatiblePC98(game as GameId, descriptor) ||
          (hosted?.layout && requirement?.dataLayout !== hosted.layout) ||
          (hosted?.sha256 && data?.sha256 !== hosted.sha256) ||
          (hosted?.bytes && data?.bytes !== hosted.bytes)) {
        throw new GameDataAcquisitionError('游戏资源与运行版本不匹配');
      }
      options.validatePublication?.(descriptor);
    }});
  };

  const getPackageFetch = (game: GameId, request?: Pick<AcquisitionRequest, 'packageFetch'>) =>
    request?.packageFetch ?? network?.packageFetch(game) ?? fetchImpl;
  const background = new Map<GameId, Promise<void>>();
  const originalMusic = new Map<GameId, {task: OriginalMusicTask; controller: AbortController}>();
  let originalConversion = Promise.resolve();
  function progress(request: Pick<AcquisitionRequest, 'onProgress'>, key: Parameters<Translate>[0], values: Record<string, unknown> = {}) {
    request.onProgress?.({stage: 'package', message: t(key, values),
      ...(typeof values.completed === 'number' ? {completed: values.completed} : {}),
      ...(typeof values.total === 'number' ? {total: values.total} : {})});
  }
  async function installedChanged(game: GameId) {
    // Metadata publication is secondary to the committed canonical transaction.
    try {await metadata.refreshInstalled?.(game);} catch {}
  }
  function developmentDescriptor(game: GameId, host: SiteManifest): PackageDescriptor | null {
    const hosted = host.games[game], data = hosted?.gameData;
    if (!hosted || !data?.source) return null;
    const files: PackageDescriptor['files'] = {'game-data': {revision: data.version, source: 'game-data', target: `/${data.path}`, bytes: data.bytes, sha256: data.sha256}};
    const ogg = hosted.music.ogg, mount = PRODUCT_GAMES[game].package.musicMounts.ogg || '/bgm-ogg';
    const entries = Array.isArray(ogg?.files) && Array.isArray(ogg?.sizes) && Array.isArray(ogg?.sha256)
      ? ogg.files.map((name, index) => ({name, bytes: Number(ogg.sizes[index]), sha256: String(ogg.sha256[index] || '')}))
        .filter(item => item.name && Number.isSafeInteger(item.bytes) && item.bytes > 0 && /^[a-f0-9]{64}$/i.test(item.sha256)) : [];
    for (const item of entries) files[`ogg:${item.name}`] = {revision: ogg?.version || data.version, source: item.name,
      target: `${mount.replace(/\/$/, '')}/${item.name}`, bytes: item.bytes, sha256: item.sha256};
    const ids = entries.map(item => `ogg:${item.name}`);
    return {schema: PACKAGE_DESCRIPTOR_SCHEMA, game, revision: data.version,
      runtimeRequirement: {protocol: HOST_PROTOCOL, target: game, dataFile: 'game-data', dataLayout: data.layout},
      files, base: {files: ['game-data']}, components: ids.length ? {ogg: {type: 'ogg', files: ids}} : {}};
  }
  async function verifiedNativeFile(current: InstalledPackageGeneration, id: string, signal?: AbortSignal) {
    checkPreparationAbort(signal);
    const file = current.descriptor.files[id], ref = current.files[id]?.objectId;
    if (!ref || !file?.bytes || !file.sha256) return false;
    return verifyPackageObject(ref, file.bytes, file.sha256);
  }
  // Development descriptors declare only DATA and the optional album.
  async function retainNativeFonts(descriptor: PackageDescriptor, current: InstalledPackageGeneration | null, signal?: AbortSignal) {
    if (!current || incompatiblePC98(current.game, current.descriptor)) return;
    const before = descriptor.base.files.length;
    for (const id of current.descriptor.base.files) {
      const file = current.descriptor.files[id];
      if (id in descriptor.files || (file.target !== '/msgothic.ttc' && file.target !== '/unifont.otf')) continue;
      if (!await verifiedNativeFile(current, id, signal)) continue;
      descriptor.files[id] = file;
      descriptor.base.files.push(id);
    }
    return descriptor.base.files.length > before ? current.id : undefined;
  }
  async function installDevelopment(game: GameId, host: SiteManifest, request: AcquisitionRequest): Promise<InstalledPackageResult | null> {
    if (PRODUCT_GAMES[game].dataProvider !== 'retail-memory') return null;
    const descriptor = developmentDescriptor(game, host), hosted = host.games[game];
    if (!descriptor || !hosted?.gameData.source) return null;
    const policy = PRODUCT_GAMES[game].musicRuntime;
    const eagerOgg = !('onDemandOgg' in policy && policy.onDemandOgg) &&
      (isPC98(game) ? request.music === 'ogg-akyu' : isOgg(request.music));
    checkPreparationAbort(request.signal);
    try {
      request.onAcquisitionActivity?.(true);
      progress(request, 'package.installingResources');
      const expectedGenerationId = isNativePC98(game)
        ? await retainNativeFonts(descriptor, (await readCurrent(game, {gameVersion: request.gameVersion})).generation, request.signal)
        : undefined;
      const result = await deps.installAcquired({descriptor, source: 'remote', signal: request.signal, expectedGenerationId,
        onTotals: request.onPackageTotals,
        desiredFileIds: [...descriptor.base.files, ...(eagerOgg ? runtimeOggFileIds(descriptor, request.productId) : [])],
        acquire: async (id, declaration) => {
          checkPreparationAbort(request.signal);
          if (id !== 'game-data' && descriptor.base.files.includes(id)) return null;
          const source = id === 'game-data' ? hosted.gameData.source! : `${typeof hosted.music.ogg?.base === 'string' ? hosted.music.ogg.base : ''}${declaration.source}`;
          const response = await getPackageFetch(game, request)(new URL(source, baseUrl), {cache: 'no-store', signal: request.signal});
          if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
          const bytes = await response.arrayBuffer(); checkPreparationAbort(request.signal); return bytes;
        }, onProgress: value => progress(request, 'package.installingResourcesProgress', {...value}),
      });
      checkPreparationAbort(request.signal); await installedChanged(game); return result;
    } finally {request.onAcquisitionActivity?.(false);}
  }
  const installRequestedPackage = installPublished;

  async function migratePreload(generation:InstalledPackageGeneration, request:AcquisitionRequest, source:'local'|'remote'='remote') {
    if (!isLegacyPreloadPackage(generation)) return generation;
    const read = async (id:string):Promise<Blob> => {
      checkPreparationAbort(request.signal);
      const declaration=generation.descriptor.files[id], objectId=generation.files[id]?.objectId;
      const stored=objectId?await readPackageObject(objectId):null;
      if (!declaration || !stored || !await packageObjectMatches(stored,declaration.bytes??null,declaration.sha256??null))
        throw Error('Legacy game resource is missing or damaged: '+id);
      return stored.blob??new Blob([stored.data!]);
    };
    const converted=await splitPreloadPackage(generation,{read,signal:request.signal});
    if (!converted) return generation;
    progress(request,'package.installingResources');
    try {
      const result=await deps.installAcquired({descriptor:converted.descriptor,source,reuseCurrent:true,expectedGenerationId:generation.id,
        desiredFileIds:[...new Set([...Object.keys(generation.files).filter(id=>converted.descriptor.files[id]),...converted.payloads.keys()])],
        signal:request.signal,acquire:async id=>converted.payloads.get(id)??read(id)});
      await installedChanged(generation.game);
      return result.generation;
    } catch (error) {
      checkPreparationAbort(request.signal);
      const current = await deps.readCurrent(generation.game, {gameVersion: descriptorGameVersion(generation.descriptor)});
      checkPreparationAbort(request.signal);
      if (current.generation?.id !== generation.id) {
        if (current.generation) return current.generation;
        throw error;
      }
      request.onWarning?.(preparationErrorText(error));
      // Failed writes leave the old generation current. Runtime can read it
      // through the same legacy decoder without persisting another copy.
      return generation;
    }
  }

  async function acquire(request: AcquisitionRequest): Promise<PackageAcquisitionResult> {
    const installPublished: typeof installRequestedPackage = async (game, options) => {
      const result=await installRequestedPackage(game, game === 'th128' && options.preferredLanguage == null
        ? {...options, preferredLanguage: request.language} : options);
      return {...result,generation:await migratePreload(result.generation,request)};
    };
    checkPreparationAbort(request.signal);
    const game = gameIdForProduct(request.productId);
    const gameVersion = request.gameVersion ?? getGameVersion(game);
    request = {...request, gameVersion};
    let metadataSnapshot = metadata.getSnapshot();
    if ((request.productId === 'th128mp' && !th128RoomAvailable(metadataSnapshot.siteManifest, baseUrl)) ||
      !productEnabledForBuild(request.productId, testBuild || metadataSnapshot.siteManifest?.shared.testBuild === true)) throw new Error('该游戏仅在测试版开启');
    if (gameVersion === 'beauty') {
      // Keep both committed installations. Cached beauty launches are offline
      // and never consult or install an original publication.
      const local = await deps.readCurrent(game, {gameVersion}); checkPreparationAbort(request.signal);
      if (local.generation) {
        const generation = await migratePreload(local.generation, request, local.installation?.source === 'local' ? 'local' : 'remote');
        return installedResult(await repair({...local, generation}, request), request);
      }
      if (originalResourcesRequireImport(metadataSnapshot.siteManifest, game)) throw new GameDataAcquisitionError(t('package.importServerNoFiles'));
      try {
        request.onAcquisitionActivity?.(true);
        const publication = await getPublication(gameVersion, request.signal);
        if (!publication.catalog?.games[game]) throw new Error(`${game} 尚未提供美化版资源`);
        progress(request, 'package.installingResources');
        const result = await installPublished(game, {...publication, gameVersion, addComponents: [], onTotals: request.onPackageTotals,
          fetchImpl: getPackageFetch(game, request), signal: request.signal,
          onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
        checkPreparationAbort(request.signal); await installedChanged(game);
        return {kind: 'managed', generation: result.generation, deferredUpdate: null};
      } catch (error) {
        checkPreparationAbort(request.signal);
        throw new GameDataAcquisitionError(downloadFailureDetail(error, t) || preparationErrorText(error), {cause: error});
      } finally {request.onAcquisitionActivity?.(false);}
    }
    // Development materializes the currently selected OGG before reusing current,
    // exactly as main does. Ordinary installed launches never await metadata.
    if (metadataSnapshot.siteManifest?.profile === 'web-development' && !originalResourcesRequireImport(metadataSnapshot.siteManifest, game)) await installDevelopment(game, metadataSnapshot.siteManifest, request);
    let installed = await deps.readCurrent(game, {gameVersion: request.gameVersion ?? "original"}); checkPreparationAbort(request.signal);
    if (installed.generation && isLegacyPreloadPackage(installed.generation)) {
      installed={...installed,generation:await migratePreload(installed.generation,request,installed.installation?.source==='local'?'local':'remote')};
    }
    if (game === 'th075' && installed.generation && !isTh075Resources(installed.generation)) {
      const previous=installed.generation;
      request.onAcquisitionActivity?.(true);
      try {
        const {splitTh075LocalData}=await import('./retail-package');
        const {readManagedRuntimeData}=await import('../../src/launcher/runtime-preparation.mts');
        const converted=await splitTh075LocalData(previous,readManagedRuntimeData,request.signal,
          value=>progress(request,'package.migratingLegacyProgress',value));
        const result=await deps.installAcquired({descriptor:converted.descriptor,source:installed.installation?.source || 'local',
          reuseCurrent:true,expectedGenerationId:previous.id,signal:request.signal,
          desiredFileIds:[...new Set([...converted.payloads.keys(),...Object.keys(previous.files).filter(id=>converted.descriptor.files[id])])],
          acquire:async id=>converted.payloads.get(id) || null,
          onProgress:value=>progress(request,'package.installingResourcesProgress',{...value})});
        installed={...installed,...result};await installedChanged(game);
        await garbageCollectPackageStore().catch(error=>request.onWarning?.(preparationErrorText(error)));
      } finally {request.onAcquisitionActivity?.(false);}
    }
    if (installed.generation) {
      const cloudLanguages = metadataSnapshot.siteManifest?.games.th128?.th128LanguagePacks;
      const current = installed.generation;
      const retail = current.descriptor.runtimeRequirement;
      const localRetail = retail?.retailVorbis === 1 || retail?.retailPcm === 1;
      if (game === 'th128' && !cloudLanguages && localRetail &&
          ['ja', 'lang_zh-hans', 'lang_en'].includes(request.language) && th128MountedLanguage(current, request.language) !== request.language) {
        try {
          request.onAcquisitionActivity?.(true);
          progress(request, 'package.installingResources');
          const edition = await loadTh128Language(current.descriptor.files['game-data'].sha256!, request.language, request.signal);
          if (!edition || edition.id !== request.language) throw Error('Requested TH12.8 language is unavailable: ' + request.language);
          const descriptor = await replaceTh128RetailLanguage(current.descriptor, edition);
          const file = descriptor.components.language.entries![0].file;
          const result = await deps.installAcquired({descriptor, desiredFileIds: Object.keys(descriptor.files), source: 'local',
            reuseCurrent: true, expectedGenerationId: current.id, signal: request.signal, acquire: async id => id === file ? edition.blob : null});
          await installedChanged(game);
          return {kind: 'managed', generation: result.generation, deferredUpdate: null};
        } finally {request.onAcquisitionActivity?.(false);}
      }
      const th128Publication = game === 'th128' && !cloudLanguages && !localRetail && metadataSnapshot.siteManifest?.shared.resourceMode !== 'import'
        && !requiresLocalGameData(metadataSnapshot, game)
        ? metadataSnapshot.releaseCatalog?.games.th128 : undefined;
      if (th128Publication && Array.isArray(th128Publication.locales) && th128Publication.locales.includes(request.language) &&
          th128MountedLanguage(installed.generation, request.language) !== request.language) {
        try {
          request.onAcquisitionActivity?.(true);
          progress(request, 'package.installingResources');
          const result = await installPublished(game, {catalog: metadataSnapshot.releaseCatalog!, catalogUrl, gameVersion,
            expectedGenerationId: installed.generation.id, fetchImpl: getPackageFetch(game, request), preferredLanguage: request.language,
            onTotals: request.onPackageTotals,
            signal: request.signal, onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
          checkPreparationAbort(request.signal); await installedChanged(game);
          return {kind: 'managed', generation: result.generation, deferredUpdate: null};
        } finally {request.onAcquisitionActivity?.(false);}
      }
      const needsNativeData = incompatiblePC98(game, installed.generation.descriptor);
      if (isPC98(game) && (!metadataSnapshot.releaseCatalog || !metadataSnapshot.siteManifest)) {
        try {await metadata.initialize();} catch {checkPreparationAbort(request.signal);}
        metadataSnapshot = metadata.getSnapshot();
      }
      const publishedRevision = originalResourcesRequireImport(metadataSnapshot.siteManifest, game)
        ? undefined : metadataSnapshot.releaseCatalog?.games[game]?.revision;
      const pc98Update = isPC98(game) && !!publishedRevision && publishedRevision !== installed.generation.descriptor.revision;
      if (!needsNativeData && !pc98Update) installed = await repair(installed, request);
      if (isPC98(game)) {
        const generation = installed.generation!;
        const legacyTh01 = game === 'th01' && generation.descriptor.runtimeRequirement?.dataLayout === 'sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579';
        if (legacyTh01 && !metadataSnapshot.siteManifest) {
          try {await metadata.initialize();} catch {checkPreparationAbort(request.signal);}
          metadataSnapshot = metadata.getSnapshot();
        }
        const hostedLayout = metadataSnapshot.siteManifest?.games[game]?.gameData?.layout;
        const installedLayout = generation.descriptor.runtimeRequirement?.dataLayout;
        const incompatible = !isLegacyPreloadPackage(generation) && !!hostedLayout && !!installedLayout && hostedLayout !== installedLayout;
        const published = originalResourcesRequireImport(metadataSnapshot.siteManifest, game)
          ? undefined : metadataSnapshot.releaseCatalog?.games[game];
        if (needsNativeData || incompatible || pc98Update) {
          if (!published) throw new GameDataAcquisitionError(t('package.incompatibleUpdateUnavailable'));
          request.onAcquisitionActivity?.(true);
          try {
            progress(request, 'package.installingResources');
            const result = await installPublished(game, {catalog: metadataSnapshot.releaseCatalog!, catalogUrl,
              gameVersion, expectedGenerationId: generation.id, preserveLocalSource: true, signal: request.signal, onTotals: request.onPackageTotals,
              fetchImpl: getPackageFetch(game, request), onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
            checkPreparationAbort(request.signal);
            await installedChanged(game);
            return {kind: 'managed', generation: result.generation, deferredUpdate: null};
          } finally {request.onAcquisitionActivity?.(false);}
        }
      } else {
      const requiredLayout = metadata.getSnapshot().siteManifest?.games[game]?.gameData.layout;
      const installedLayout = installed.generation!.descriptor.runtimeRequirement?.dataLayout;
      if (!isLegacyPreloadPackage(installed.generation) && requiredLayout && installedLayout && requiredLayout !== installedLayout &&
          !(isTh075Resources(installed.generation) && requiredLayout === 'sha256-31f13ab255731fc7490659c30a8105ce7377a873c26ef64c8c7af1e9e0669759')) {
        request.onAcquisitionActivity?.(true);
        try {
          progress(request, 'package.installingResources');
          if (originalResourcesRequireImport(metadataSnapshot.siteManifest, game)) throw new GameDataAcquisitionError(t('package.importServerNoFiles'));
          const publication = await getPublication(gameVersion, request.signal);
          if (!publication.catalog?.games[game]) throw new Error('游戏资源与当前版本不兼容，请更新游戏资源');
          const result = await installPublished(game, {...publication, gameVersion,
            expectedGenerationId: installed.generation!.id, preserveLocalSource: true,
            addComponents: [], signal: request.signal, fetchImpl: getPackageFetch(game, request), onTotals: request.onPackageTotals,
            onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
          checkPreparationAbort(request.signal);
          if (result.generation.descriptor.runtimeRequirement?.dataLayout !== requiredLayout)
            throw new Error('游戏资源与当前版本不兼容，请更新游戏资源');
          installed = {...installed, generation: result.generation};
          await installedChanged(game);
        } catch (error) {
          checkPreparationAbort(request.signal);
          throw new GameDataAcquisitionError(downloadFailureDetail(error, t) || preparationErrorText(error), {cause: error});
        } finally {request.onAcquisitionActivity?.(false);}
      }
      }
      if (legacyTh075Publication(installed.generation!))return {kind:'managed',generation:installed.generation!,deferredUpdate:null};
      if (request.updateBeforePrepare) return installedResult(installed, request);
      if (originalResourcesRequireImport(metadataSnapshot.siteManifest, game)) return {kind:'managed',generation:installed.generation!,deferredUpdate:null};
      const published = metadataSnapshot.releaseCatalog?.games[game];
      return {kind:'managed', generation:installed.generation!,
        deferredUpdate: published?.revision === installed.generation!.descriptor.revision ? null : installed};
    }
    if (!metadataSnapshot.releaseCatalog) {try {await metadata.initialize();} catch {} checkPreparationAbort(request.signal); metadataSnapshot = metadata.getSnapshot();}
    const {siteManifest: host, releaseCatalog: catalog} = metadataSnapshot;
    if (host && !requiresLocalGameData(metadataSnapshot, game) && catalog?.games[game]) {
      try {
        request.onAcquisitionActivity?.(true);
        progress(request, 'package.installingResources');
        const result = await installPublished(game, {catalog, catalogUrl, gameVersion: request.gameVersion ?? "original", addComponents: [], fetchImpl: getPackageFetch(game, request), signal: request.signal,
          onTotals: request.onPackageTotals,
          onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
        checkPreparationAbort(request.signal); await installedChanged(game);
        return {kind: 'managed', generation: result.generation, deferredUpdate: null};
      } catch (error) {
        checkPreparationAbort(request.signal);
        if (error instanceof Error && error.name === 'AbortError') throw error;
        throw new GameDataAcquisitionError(downloadFailureDetail(error, t) || preparationErrorText(error), {cause: error});
      } finally {request.onAcquisitionActivity?.(false);}
    }
    if (!host) throw new GameDataAcquisitionError(metadataSnapshot.releaseCatalogError
      ? t('package.remoteUnavailableNoLocal', {game: game, reason: preparationErrorText(metadataSnapshot.releaseCatalogError)})
      : t('package.releaseNotReadyNoLocal', {game: game}));
    if (productRequiresImport(game) || originalResourcesRequireImport(host, game)) throw new GameDataAcquisitionError(t('package.importServerNoFiles'));
    if (host.shared.resourceMode === 'external') throw new GameDataAcquisitionError('外部游戏资源当前不可用，请检查网络 / CDN，或导入本地游戏包');
    if (PRODUCT_GAMES[game].dataProvider === 'retail-memory') {
      try {
        const result = await installDevelopment(game, host, request);
        if (result) return {kind: 'managed', generation: result.generation, deferredUpdate: null};
      } catch (error) {checkPreparationAbort(request.signal); throw new GameDataAcquisitionError(downloadFailureDetail(error, t) || preparationErrorText(error), {cause: error});}
      throw new GameDataAcquisitionError(t('package.importServerNoFiles'));
    }
    const hosted = host.games[game];
    if (!hosted) throw new Error(t('runtime.hostManifestMissingGame', {game}));
    const entry = isMultiplayerProductId(request.productId) ? hosted.multiplayerRuntime : hosted.runtime;
    if (!entry) throw new Error(t('runtime.multiplayerRuntimeMissing', {game: game}));
    return {kind: 'direct-preload', host, entry, gameData: hosted.gameData};
  }
  async function repair(installed: CurrentPackageGeneration, request: AcquisitionRequest) {
    if (!indexedDBAvailable() && !dependencies?.repairInstalled) return installed;
    const game = gameIdForProduct(request.productId);
    let active = false;
    try {
      const generation = await deps.repairInstalled(installed, {
        allowRemoteFile: id => !originalResourcesRequireImport(metadata.getSnapshot().siteManifest, game) || !originalResourceFileIds(installed.generation!.descriptor).includes(id),
        getPublication: async () => {
          active = true;
          request.onAcquisitionActivity?.(true);
          progress(request, 'package.installingResources');
          if (!metadata.getSnapshot().releaseCatalog) await metadata.initialize();
          return getPublication(request.gameVersion, request.signal);
        },
        fetchImpl: getPackageFetch(game, request), signal: request.signal,
        onTotals: request.onPackageTotals,
        onProgress: value => progress(request, 'package.installingResourcesProgress', {...value}),
      });
      checkPreparationAbort(request.signal);
      if (generation !== installed.generation) await installedChanged(game);
      return {...installed, generation};
    } catch (error) {
      checkPreparationAbort(request.signal);
      let failure = error;
      if (request.decideUpdate) {
        try {
          const updated = await installedResult(installed, {...request, updateBeforePrepare: true});
          if (updated.kind === 'managed' && updated.generation.id !== installed.generation?.id)
            return {...installed, generation: updated.generation};
        } catch (updateError) {failure = updateError;}
      }
      checkPreparationAbort(request.signal);
      throw new GameDataAcquisitionError(downloadFailureDetail(failure, t) || preparationErrorText(failure), {cause: failure});
    } finally {if (active) request.onAcquisitionActivity?.(false);}
  }
  function originalFileNames(game: GameId): readonly string[] {
    return getGameVersion(game) === 'original' ? retailRequiredFiles(game) : [];
  }
  async function loadTh128Language(dataHash: string, preferred: string, signal?: AbortSignal) {
    const {generation} = await readCurrent('th128');
    checkPreparationAbort(signal);
    const editions = generation?.descriptor.components.language?.entries?.filter(row => generation.files[row.file]?.objectId);
    const publishedEdition = metadata.getSnapshot().releaseCatalog?.games.th128;
    const mounted = editions?.find(row => row.id === preferred) ?? (!publishedEdition ? editions?.[0] : undefined);
    const objectId = mounted && generation?.files[mounted.file]?.objectId;
    if (mounted && objectId && generation?.descriptor.files['game-data']?.sha256 === dataHash) {
      const object = await readPackageObject(objectId);
      const blob = object?.blob ?? (object?.data ? new Blob([object.data]) : null);
      const row = generation.descriptor.files[mounted.file];
      if (blob && blob.size === row.bytes && await deps.hash(await blob.arrayBuffer()) === row.sha256) return {...mounted, blob};
    }
    const fetchImpl = getPackageFetch('th128');
    const catalog = metadata.getSnapshot().releaseCatalog;
    if (!catalog?.games.th128 || requiresLocalGameData(metadata.getSnapshot(), 'th128')) return null;
    const published = await fetchPublishedPackage('th128', {catalog, catalogUrl, fetchImpl, signal});
    const entries = published?.descriptor.components.language?.entries;
    const selected = entries?.find(row => row.id === preferred) ?? entries?.find(row => row.id === 'ja') ?? entries?.[0];
    if (!published || !selected) throw Error('TH12.8 server language package is unavailable');
    if (published.descriptor.files['game-data']?.sha256 !== dataHash) throw Error('TH12.8 game DAT does not match the server language package');
    const row = published.descriptor.files[selected.file];
    const bytes = await fetchPackageFile(row, published.descriptorUrl, {fetchImpl, signal});
    const blob = bytes instanceof Blob ? bytes : bytes && new Blob([bytes]);
    if (!blob || blob.size !== row.bytes || await deps.hash(await blob.arrayBuffer()) !== row.sha256) throw Error('TH12.8 language component checksum mismatch');
    return {...selected, blob};
  }
  const validSharedFont=async(font:Blob)=>font.size>0 && font.size<=64*1024*1024 && ['ttcf','OTTO','\0\x01\0\0','true'].includes(await font.slice(0,4).text());
  async function readSharedFont(target:string,signal?:AbortSignal,preferredGame?:GameId):Promise<Blob|null> {
    checkPreparationAbort(signal);
    if(!indexedDBAvailable() || !globalThis.indexedDB)return null;
    const candidates=Object.keys(PRODUCT_GAMES) as GameId[];
    if(preferredGame){const index=candidates.indexOf(preferredGame);if(index>=0)candidates.splice(index,1);candidates.unshift(preferredGame);}
    for(const candidate of candidates) for(const gameVersion of ['original','beauty'] as const) {
      checkPreparationAbort(signal);
      const current=await deps.readCurrent(candidate,{gameVersion}).catch(()=>null),generation=current?.generation;
      const id=generation?.descriptor.base.files.find(id=>generation.descriptor.files[id]?.target===target);
      const reference=id?generation?.files[id]?.objectId:undefined;if(!reference)continue;
      const stored=await readPackageObject(reference).catch(()=>null);
      const font=stored?.blob??(stored?.data?.byteLength?new Blob([stored.data]):null),declaration=id?generation?.descriptor.files[id]:null;
      if(font && declaration && await validSharedFont(font) && await packageObjectMatches(stored,declaration.bytes??null,declaration.sha256??null)) {
        checkPreparationAbort(signal);return font;
      }
    }
    checkPreparationAbort(signal);return null;
  }
  async function fetchSharedFont(game:GameId,target:string,signal?:AbortSignal) {
    checkPreparationAbort(signal);
    const shared = metadata.getSnapshot().siteManifest?.shared;
    if (shared?.resourceMode === 'import') return null;
    const path = target === '/msgothic.ttc' ? shared?.vanillaFont : shared?.unicodeFont;
    const response = await getPackageFetch(game)(new URL(path ?? 'shared' + target, baseUrl), {signal, cache: 'reload'});
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const font = await response.blob();
    if (!await validSharedFont(font)) throw Error('Invalid font response');
    return font;
  }
  async function reuseSharedFonts(generation:InstalledPackageGeneration,targets:readonly string[],signal?:AbortSignal,download=false) {
    const descriptor=structuredClone(generation.descriptor),payloads=new Map<string,Blob>();
    for(const target of targets) {
      if(descriptor.base.files.some(id=>descriptor.files[id].target===target && generation.files[id]?.objectId))continue;
      const font=await readSharedFont(target,signal,generation.game) ?? (download
        ? await fetchSharedFont(generation.game,target,signal).catch(() => {checkPreparationAbort(signal);return null;}) : null);
      if(!font)continue;
      const hash=await sha256Hex(new Uint8Array(await font.arrayBuffer()));checkPreparationAbort(signal);
      const id=Object.keys(descriptor.files).find(id=>descriptor.files[id].target===target)??`shared-font-${target.slice(1).replace(/[^a-z0-9]/gi,'-')}-${hash.slice(0,16)}`;
      descriptor.files[id]={target,source:target.slice(1),revision:hash,sha256:hash,bytes:font.size};
      descriptor.base.files=[...new Set([...descriptor.base.files,id])];payloads.set(id,font);
    }
    if(!payloads.size)return generation;
    const version=descriptorGameVersion(descriptor),current=await deps.readCurrent(generation.game,{gameVersion:version});
    const result=await deps.installAcquired({descriptor,source:current.installation?.source??'local',reuseCurrent:true,expectedGenerationId:generation.id,signal,
      desiredFileIds:[...new Set([...Object.keys(generation.files),...payloads.keys()])],acquire:async id=>payloads.get(id)??null});
    await installedChanged(generation.game);return result.generation;
  }
  async function convertOriginal(game: GameId, inputs: readonly RetailInput[], archivePassword: string | undefined, signal?: AbortSignal, onProgress?: AcquisitionRequest['onProgress'],
    onPackage?: (value: RetailPackage, track: RetailTrack) => Promise<void>, onTrack?: (track: RetailTrack) => void) {
    if (!originalFileNames(game).length) throw Error(t('package.originalUnavailable'));
    const host = metadata.getSnapshot().siteManifest;
    const expected = host?.games[game]?.gameData;
    const fontPolicy = retailFontTargets(game);
    const deferFonts = game === 'th128' && host?.shared.resourceMode === 'import';
    const fontTargets = deferFonts ? [] : fontPolicy.fontTargets;
    const optionalFontTargets = deferFonts ? fontPolicy.fontTargets : fontPolicy.optionalFontTargets;
    async function loadResource(target: string) {
      checkPreparationAbort(signal);
      if (retailSupplementalTargets(game).includes(target)) {
        try {
          const current=(await readCurrent(game)).generation;
          const id=current && Object.keys(current.files).find(id=>current.descriptor.files[id]?.target===target);
          const objectId=id?current?.files[id]?.objectId:undefined;
          const stored=objectId?await readPackageObject(objectId):null;
          if (stored && await packageObjectMatches(stored,current!.descriptor.files[id!].bytes??null,current!.descriptor.files[id!].sha256??null))
            return stored.blob??new Blob([stored.data!]);
          if (host?.shared.resourceMode==='import') return null;
          const publication=await getPublication(getGameVersion(game),signal);
          if (!publication.catalog?.games[game]) return null;
          const published=await fetchPublishedPackage(game,{...publication,signal,fetchImpl:getPackageFetch(game)});
          const declaration=published && Object.values(published.descriptor.files).find(file=>file.target===target);
          if (!published || !declaration?.sha256 || !declaration.bytes || declaration.bytes>2*1024*1024) return null;
          const data=await fetchPackageFile(declaration,published.descriptorUrl,{fetchImpl:getPackageFetch(game),signal});
          if (!data) return null;
          const blob=data instanceof Blob?data:new Blob([data]);
          if (blob.size!==declaration.bytes || await sha256Hex(new Uint8Array(await blob.arrayBuffer()))!==declaration.sha256)
            throw Error('Damaged supplemental resource: '+target);
          return blob;
        } catch (error) {checkPreparationAbort(signal);return null;}
      }
      const cached=await readSharedFont(target,signal,game);if(cached)return cached;
      try {
        return await fetchSharedFont(game,target,signal);
      } catch (error) {
        checkPreparationAbort(signal);
        if (fontTargets.includes(target)) throw Error(`${target.slice(1)}: ${preparationErrorText(error)}`, {cause: error});
      }
      return null;
    }
    checkPreparationAbort(signal);
    const {convertRetailPackage} = await import('./retail-package');
    // A later music-only import can reuse the retained original DAT. Prepared
    // DATA containers are not guessed to be retail archives.
    const required = retailRequiredFiles(game);
    if (game !== 'th06' && required.length === 1 && inputs.length === 1 && inputs[0].name.toLowerCase() === 'thbgm.dat') {
      const current = await readCurrent(game);
      const generation = current.generation;
      if (generation) {
        const id = generation.descriptor.base.files.find(id => generation.descriptor.files[id].target.endsWith('/' + required[0])) ??
          generation.descriptor.runtimeRequirement?.dataFile;
        const objectId = id && generation.files[id]?.objectId;
        const object = objectId ? await readPackageObject(objectId) : null;
        const archive = object?.blob ?? (object?.data ? new Blob([object.data]) : null);
        if (archive && await (await import('../../src/launcher/retail-archive.mjs')).hasRetailDatHeader(archive))
          inputs = [new File([archive], required[0]), ...inputs];
      }
    }
    return convertRetailPackage({game, expected, inputs, archivePassword, fontTargets, optionalFontTargets, loadResource, signal,
      languageAtLaunch: game === 'th128' && !!host?.games.th128?.th128LanguagePacks,
      loadTh128Language: hash => loadTh128Language(hash, getGameLanguage(game) || 'ja', signal),
      onPackage,
      onDataProgress: value => progress({onProgress}, 'package.importingProgress', {game, ...value}),
      onTrack: track => {onTrack?.(track); progress({onProgress}, 'package.originalEncoding', {...track, completed: track.completed + 1});}});
  }
  async function importOriginal(game: GameId, inputs: readonly RetailInput[], {signal, onProgress, archivePassword}: Pick<AcquisitionRequest, 'signal' | 'onProgress'> & {archivePassword?: string} = {}) {
    if (!indexedDBAvailable()) throw Error(t('package.indexedDbUnavailable'));
    if (game !== 'th13') return importOriginalProgressively(game, inputs, {signal, onProgress, archivePassword});
    const current = (await readCurrent(game)).generation;
    const {descriptor, payloads} = await convertOriginal(game, inputs, archivePassword, signal, onProgress);
    const desired = new Set(payloads.keys());
    const result = await deps.installAcquired({descriptor, desiredFileIds: [...desired], source: 'local',
      reuseCurrent: true, expectedGenerationId: current?.id ?? null, signal,
      acquire: async id => payloads.get(id) ?? null,
      onProgress: value => progress({onProgress}, 'package.importingProgress', {...value})});
    await installedChanged(game);
    try {void requestPersistence?.().catch(() => {});} catch {}
    return result.generation;
  }
  function importOriginalProgressively(game: GameId, inputs: readonly RetailInput[], {signal, onProgress, archivePassword}: Pick<AcquisitionRequest, 'signal' | 'onProgress'> & {archivePassword?: string}) {
    originalMusic.get(game)?.controller.abort();
    const controller = new AbortController(), listeners = new Set<() => void>();
    const cancel = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', cancel, {once: true}); if (signal?.aborted) cancel();
    let state: OriginalMusicProgress = {generation: null, name: '', completed: 0, total: 0, done: false, error: null};
    let verifier: ReturnType<typeof reuseVerifiedPackageObjects> | undefined, readyPublished = false;
    let retained: InstalledPackageGeneration | null = null;
    const retainedPayloads = new Map<string, Blob>();
    const publish = (patch: Partial<OriginalMusicProgress>) => {state = {...state, ...patch}; for (const listener of listeners) listener();};
    let resolveReady!: (generation: InstalledPackageGeneration) => void, rejectReady!: (error: unknown) => void;
    const ready = new Promise<InstalledPackageGeneration>((resolve, reject) => {resolveReady = resolve; rejectReady = reject;});
    const task: OriginalMusicTask = {
      done: Promise.resolve(), getSnapshot: () => state,
      subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};},
      waitFor(ids, waitSignal) {
        return new Promise((resolve, reject) => {
          const cleanup = () => {listeners.delete(check); waitSignal?.removeEventListener('abort', abort);};
          const abort = () => {cleanup(); reject(waitSignal?.reason ?? new DOMException('Aborted', 'AbortError'));};
          const check = () => {
            if (state.generation && ids.every(id => !!state.generation!.files[id]?.objectId)) {cleanup(); resolve(state.generation);}
            else if (state.done) {cleanup(); reject(Error(state.error || t('music.initialOggIncomplete')));}
          };
          listeners.add(check); waitSignal?.addEventListener('abort', abort, {once: true});
          if (waitSignal?.aborted) abort(); else check();
        });
      },
    };
    originalMusic.set(game, {task, controller});
    task.done = originalConversion.then(() => convertOriginal(game, inputs, archivePassword, controller.signal, onProgress,
      async ({descriptor, payloads}, track) => {
        const previous = state.generation;
        const current = previous ?? (await readCurrent(game)).generation;
        if (!previous && current) {
          const data = descriptor.runtimeRequirement?.dataFile, oldData = current.descriptor.runtimeRequirement?.dataFile;
          if (data && oldData && descriptor.files[data]?.sha256 === current.descriptor.files[oldData]?.sha256) retained = current;
        }
        const installingPcm = descriptor.runtimeRequirement?.retailPcm === 1;
        const retainingPcm = retained?.descriptor.runtimeRequirement?.retailPcm === 1;
        const incomingMusic = descriptor.components.ogg?.files ?? [];
        const existingMusic = retained?.descriptor.components.ogg?.files;
        const keepPcm = retainingPcm && !installingPcm && incomingMusic.length < (existingMusic?.length ?? 0);
        if (keepPcm && descriptor.runtimeRequirement) {
          delete descriptor.runtimeRequirement.retailVorbis;
          descriptor.runtimeRequirement.retailPcm = 1;
          for (const id of incomingMusic) {
            delete descriptor.files[id];
            payloads.delete(id);
          }
          descriptor.components.ogg = {type: 'ogg', files: []};
        }
        // A complete soundtrack import can replace the previous format atomically.
        const retainedMusic = !installingPcm && (!retainingPcm || keepPcm) ? existingMusic : undefined;
        const desired = new Set(payloads.keys());
        for (const id of retainedMusic ?? []) {
          const row = retained!.descriptor.files[id];
          if (retained!.files[id]?.objectId && !Object.values(descriptor.files).some(next => next.target === row.target)) {
            const retainedId = Object.hasOwn(descriptor.files, id) ? `retained-${id}` : id;
            if (retainedId !== id) {
              if (!retainedPayloads.has(retainedId)) {
                const object = await readPackageObject(retained!.files[id].objectId);
                if (!object) throw Error(t('package.objectNotPersisted'));
                retainedPayloads.set(retainedId, object.blob ?? new Blob([object.data!]));
              }
              payloads.set(retainedId, retainedPayloads.get(retainedId)!);
            }
            descriptor.files[retainedId] = row;
            descriptor.components.ogg ??= {type: 'music', files: []};
            descriptor.components.ogg.files!.push(retainedId); desired.add(retainedId);
          }
        }
        const result = await deps.installAcquired({descriptor, desiredFileIds: [...desired], source: 'local',
          reuseCurrent: true, expectedGenerationId: current?.id ?? null, verifyObject: verifier?.verify, signal: controller.signal,
          acquire: async id => payloads.get(id) ?? null});
        if (verifier) verifier.remember(result.generation); else verifier = reuseVerifiedPackageObjects(result.generation);
        publish({...track, generation: result.generation});
        if (!previous) {
          await installedChanged(game);
          // The dialog retires its cancellation controller on success. Remaining
          // conversion belongs to this import, not to that finished dialog.
          signal?.removeEventListener('abort', cancel);
          readyPublished = true; resolveReady(result.generation);
          try {void requestPersistence?.().catch(() => {});} catch {}
        }
      }, track => publish({...track})))
      .then(() => {publish({done: true});}, error => {
        const reason = preparationErrorText(error);
        publish({done: true, error: reason}); rejectReady(error);
        if (readyPublished && !controller.signal.aborted) onOriginalMusicFailure?.(game, reason);
        throw error;
      })
      .finally(async () => {signal?.removeEventListener('abort', cancel); if (state.generation) await installedChanged(game);});
    // Encoding is CPU-heavy even off the game thread. Share one encoder slot
    // across titles, while preserving the already playable partial imports.
    originalConversion = task.done.catch(() => {});
    return ready;
  }
  async function importFiles(game: GameId, files: readonly (Blob & {name?: string})[],
    options: Pick<AcquisitionRequest, 'signal' | 'onProgress'> & {archivePassword?: string} = {}) {
    if (originalFileNames(game).length) {
      const {isOriginalGameSelection} = await import('./retail-input-archive');
      if (await isOriginalGameSelection(files)) {
        if (!files.every(file => typeof file.name === 'string')) throw Error(t('package.originalUnavailable'));
        progress(options, 'package.originalConverting');
        return importOriginal(game, files as readonly RetailInput[], options);
      }
    }
    if (files.length !== 1) throw Error(t('package.importOnePackage'));
    return importPackage({game, file: files[0], ...options});
  }
  async function importPackage({game, file, signal, onProgress, gameVersion}: {
    gameVersion?: GameVersion; game: GameId; file: Blob & {name?: string}; signal?: AbortSignal; onProgress?: AcquisitionRequest['onProgress'];
  }): Promise<InstalledPackageGeneration> {
    const version = gameVersion ?? getGameVersion(game);
    const request = {onProgress};
    checkPreparationAbort(signal);
    const policy = PRODUCT_GAMES[game].package;
    const maxImportBytes = 'maxImportBytes' in policy ? policy.maxImportBytes : 256 * 1024 * 1024;
    if (!(file instanceof Blob) || file.size <= 0 || file.size > maxImportBytes) throw new Error(t('package.invalidDataSize'));
    if (!indexedDBAvailable()) throw new Error(t('package.indexedDbUnavailable'));
    const host = metadata.getSnapshot().siteManifest, expected = host?.games[game]?.gameData;
    function expectedData() {if (!expected) throw new Error(t('runtime.dataDescriptorMissing', {game})); return expected;}
    async function done(result: InstalledPackageResult) {
      checkPreparationAbort(signal); await installedChanged(game);
      try {void requestPersistence?.().catch(() => {});} catch {}
      return result.generation;
    }
    async function installTh075Legacy(descriptor:PackageDescriptor,files:Map<string,{blob:Blob}>) {
      const dataId=descriptor.runtimeRequirement?.dataFile || 'game-data',data=files.get(dataId)?.blob,declaration=descriptor.files[dataId];
      if(!data||!declaration||!await packageObjectMatches({blob:data},declaration.bytes??null,declaration.sha256??null))throw Error('Invalid th075 legacy data');
      const {splitTh075LocalData}=await import('./retail-package');
      const previous={id:'local-th075-import',game:'th075',descriptor,files:{}} as InstalledPackageGeneration;
      const converted=await splitTh075LocalData(previous,async()=>({blob:data,bytes:data.size,fileId:dataId}),signal,
        value=>progress(request,'package.migratingLegacyProgress',value));
      return done(await deps.installAcquired({descriptor:converted.descriptor,source:'local',reuseCurrent:false,signal,
        desiredFileIds:[...new Set([...converted.payloads.keys(),...files.keys()].filter(id=>!!converted.descriptor.files[id]))],
        acquire:async id=>converted.payloads.get(id)??files.get(id)?.blob??null,
        onProgress:value=>progress(request,'package.importingProgress',{...value})}));
    }
    if (game==='th075' && file.name?.toLowerCase()==='th075.data') {
      const descriptor:PackageDescriptor={schema:PACKAGE_DESCRIPTOR_SCHEMA,game:'th075',gameVersion:version,revision:'local-th075-import',
        runtimeRequirement:{protocol:HOST_PROTOCOL,target:'th075',dataFile:'game-data'},
        files:{'game-data':{source:'th075.data',target:'/th075.data',revision:'local-th075-import'}},base:{files:['game-data']},components:{}};
      return installTh075Legacy(descriptor,new Map([['game-data',{blob:file}]]));
    }
    if ((game==='th06'||game==='th07') && file.name?.toLowerCase()===game+'.data') {
      const originals=await readPreloadOriginalFiles(game,file);
      const converted=await convertOriginal(game,[...originals].map(([path,blob])=>new File([blob],path.slice(1))),undefined,signal,onProgress);
      return done(await deps.installAcquired({descriptor:{...converted.descriptor,gameVersion:version},source:'local',reuseCurrent:false,
        desiredFileIds:[...converted.payloads.keys()],signal,acquire:async id=>converted.payloads.get(id)??null}));
    }
    if (typeof file.name === 'string' && rawDataImportMatchesFileName(game, file.name)) {
      const data = expectedData(), label = game;
      if (!rawDataImportSizeMatches(data, file.size)) throw new Error(t('package.rawDataSizeMismatch', {game: label, actual: file.size, expected: data.bytes}));
      progress(request, 'package.validatingRawData', {game: label});
      const bytes = await file.arrayBuffer(), hash = await deps.hash(new Uint8Array(bytes)); checkPreparationAbort(signal);
      if (!rawDataImportHashMatches(data, hash)) throw new Error(t('package.rawDataHashMismatch', {game: label}));
      let descriptor: PackageDescriptor = {...createRawDataImportPackageDescriptor(game, data, hash), gameVersion: version};
      const id = descriptor.runtimeRequirement!.dataFile;
      const desiredFileIds = [id];
      let expectedGenerationId: string | undefined;
      if (isNativePC98(game)) {
        const {generation, installation} = await readCurrent(game, {gameVersion: version});
        const ref = generation?.files[id]?.objectId, installed = generation?.descriptor.files[id];
        descriptor.files[id].sha256 = hash;
        if (generation && installation && !incompatiblePC98(game, generation.descriptor) &&
            generation.descriptor.runtimeRequirement?.dataFile === id && installed?.target === policy.dataTarget &&
            installed.bytes === data.bytes && (!installed.sha256 || rawDataImportHashMatches(data, installed.sha256))) {
          if (ref && await verifyPackageObject(ref, data.bytes, hash)) return done({generation, installation});
          // Repair only DATA in the matching publication. A raw revision would
          // trigger a fresh update on launch, discarding local supplements.
          if (installed.sha256) {
            descriptor = structuredClone(generation.descriptor);
            // The file picker supplies fonts separately, after this transaction.
            for (const key of Object.keys(generation.files)) {
              if (key !== id && await verifiedNativeFile(generation, key, signal)) desiredFileIds.push(key);
            }
            descriptor.base.files = descriptor.base.files.filter(key => desiredFileIds.includes(key));
            expectedGenerationId = generation.id;
          }
        }
      }
      progress(request, 'package.installingRawData', {game: label});
      return done(await deps.installAcquired({descriptor, desiredFileIds, source: 'local',
        reuseCurrent: expectedGenerationId !== undefined, expectedGenerationId, signal,
        acquire: async fileId => {checkPreparationAbort(signal); return fileId === id ? bytes : null;},
        onProgress: value => progress(request, 'package.installingRawDataProgress', {game: label, ...value})}));
    }
    try {
      const parsed = await deps.parseZip(file); checkPreparationAbort(signal);
      if (parsed.descriptor.game !== game) throw new Error(t('package.wrongGame', {actual: parsed.descriptor.game, expected: game}));
      const importedVersion = parsed.descriptor.gameVersion ?? (/美化|beaut(?:y|ified)/i.test(file.name ?? '') ? 'beauty' : version);
      if (normalizeGameVersion(importedVersion) === "beauty") parsed.descriptor = {...parsed.descriptor, gameVersion: "beauty"};
      const targets = new Set(parsed.descriptor.base.files.map(id => parsed.descriptor.files[id]?.target));
      const missing = requiredShared(game).find(path => !targets.has(path));
      // Older TH12.8 ZIPs contain DATA and sound, with shared fonts installed separately.
      if (missing && game !== 'th128') throw new Error(t('package.missingRequiredResource', {resource: missing.slice(1)}));
      // Historical modern-format ZIPs can carry runtime/runtimes. Accept the
      // descriptor; App-managed execution and FS code exclusion are separate.
      progress(request, 'package.importingSimple');
      if(game==='th075'&&!isTh075Resources({game,descriptor:parsed.descriptor}))return installTh075Legacy(parsed.descriptor,parsed.files);
      return done(await deps.installZip(parsed, {onProgress: value => progress(request, 'package.importingProgress', {...value})}));
    } catch (error) {if (!/Package ZIP is missing package\.json/.test(preparationErrorText(error))) throw error;}
    const data = expectedData(), legacy = await deps.parseLegacy(file); checkPreparationAbort(signal);
    if (legacy.manifest.game !== game) throw new Error(t('package.legacyWrongGame', {actual: legacy.manifest.game, expected: game}));
    if (legacy.manifest.data.path !== data.path && !(game==='th075'&&legacy.manifest.data.path==='th075.data') && !legacyPreloadPath(game,legacy.manifest.data.path)) throw new Error(t('package.dataPathMismatch'));
    if ((productRequiresImport(game) || host?.shared.resourceMode === 'import') && !legacy.offline) throw new Error(t('package.serverNoContent'));
    if (legacy.offline) {
      const missing = requiredShared(game).find(target => !legacy.offline!.shared.some(item => item.target === target));
      if (missing) throw new Error(t('package.missingRequiredResource', {resource: missing.slice(1)}));
    }
    progress(request, 'package.validatingLocalData');
    if ((await deps.hash(new Uint8Array(await legacy.data.blob.arrayBuffer()))).toLowerCase() !== legacy.manifest.data.sha256.toLowerCase()) throw new Error(t('package.dataHashFailed'));
    checkPreparationAbort(signal);
    for (let index = 0; index < legacy.music.length; index++) {
      const item = legacy.music[index]; progress(request, 'package.validatingLocalOgg', {completed: index + 1, total: legacy.music.length});
      if ((await deps.hash(new Uint8Array(await item.blob.arrayBuffer()))).toLowerCase() !== item.sha256) throw new Error(t('package.shaFailed', {name: item.name})); checkPreparationAbort(signal);
    }
    for (const item of legacy.offline?.shared ?? []) {
      progress(request, 'package.validatingLegacyResource', {resource: item.target.slice(1)});
      if ((await deps.hash(new Uint8Array(await item.blob.arrayBuffer()))).toLowerCase() !== item.sha256) throw new Error(t('package.shaFailed', {name: item.path})); checkPreparationAbort(signal);
    }
    for (const item of legacy.offline?.languages ?? []) {
      progress(request, 'package.validatingLegacyLanguage', {language: item.title});
      if ((await deps.hash(new Uint8Array(await item.blob.arrayBuffer()))).toLowerCase() !== item.sha256) throw new Error(t('package.shaFailed', {name: item.path})); checkPreparationAbort(signal);
    }
    progress(request, 'package.migratingLegacy');
    const adapted = adaptLegacyGamePackToPackage(legacy, {protocol: HOST_PROTOCOL});
    if (version === "beauty") adapted.descriptor = {...adapted.descriptor, gameVersion: version};
    if(game==='th075')return installTh075Legacy(adapted.descriptor,adapted.files);
    return done(await deps.installZip(adapted, {
      onProgress: value => progress(request, 'package.migratingLegacyProgress', {...value})}));
  }
  async function installedResult(installed: CurrentPackageGeneration, request: AcquisitionRequest): Promise<PackageAcquisitionResult> {
    if (!installed.generation) throw new Error('Installed package is unavailable');
    const game = gameIdForProduct(request.productId);
    if (originalResourcesRequireImport(metadata.getSnapshot().siteManifest, game) ||
        isMultiplayerProductId(request.productId) && installed.installation?.source === 'local')
      return {kind:'managed',generation:installed.generation,deferredUpdate:null};
    if (!request.updateBeforePrepare) return {kind: 'managed', generation: installed.generation, deferredUpdate: installed};
    if (!metadata.getSnapshot().releaseCatalog) {try {await metadata.initialize();} catch {}}
    checkPreparationAbort(request.signal);
    let publication: Awaited<ReturnType<typeof getPublication>>;
    try {publication = await getPublication(request.gameVersion ?? 'original', request.signal);}
    catch {checkPreparationAbort(request.signal); return {kind: 'managed', generation: installed.generation, deferredUpdate: null};}
    const published = publication.catalog?.games[game];
    if (published && published.revision !== installed.generation.descriptor.revision && request.decideUpdate) {
      const choice = await request.decideUpdate({message: t(installed.installation?.source === 'local' ? 'package.updateAvailableLocal' : 'package.updateAvailableRemote'),
        confirmText: t('package.updateNow'), secondaryText: '', cancelText: t('update.nextLaunch')});
      checkPreparationAbort(request.signal);
      if (choice === 'confirm') {
        request.onUpdateActivity?.(true);
        try {
          const result = await installPublished(game, {...publication, gameVersion: request.gameVersion ?? 'original', addComponents: [],
            expectedGenerationId: installed.generation.id, preserveLocalSource: true, signal: request.signal,
            fetchImpl: getPackageFetch(game), preferredLanguage: request.language,
            onProgress: value => progress(request, 'package.installingResourcesProgress', {...value})});
          checkPreparationAbort(request.signal); await installedChanged(game);
          return {kind: 'managed', generation: result.generation, deferredUpdate: null};
        } finally {request.onUpdateActivity?.(false);}
      }
    }
    // The room-entry decision is final for this run, including "next launch".
    return {kind: 'managed', generation: installed.generation, deferredUpdate: null};
  }
  function startBackgroundUpdate(installed: CurrentPackageGeneration, request: AcquisitionRequest): Promise<void> {
    const game = gameIdForProduct(request.productId);
    if (originalResourcesRequireImport(metadata.getSnapshot().siteManifest, game)) return Promise.resolve();
    const existing = background.get(game); if (existing) return existing;
    if (!installed.generation) return Promise.resolve();
    if (legacyTh075Publication(installed.generation))return Promise.resolve();
    const task = (async () => {
      if (!metadata.getSnapshot().releaseCatalog) await metadata.initialize();
      const {catalog, catalogUrl: publicationUrl} = await getPublication(request.gameVersion ?? 'original');
      const published = catalog?.games[game];
      if (!published || published.revision === installed.generation!.descriptor.revision) return;
      const current = await readCurrent(game, {gameVersion:request.gameVersion ?? 'original'});
      // Another tab/import may have changed current after this launch pinned it.
      if (current.generation?.id !== installed.generation!.id) return;
      const result = await installPublished(game, {catalog, catalogUrl:publicationUrl, gameVersion:request.gameVersion ?? 'original', addComponents:[], preserveLocalSource:true,
        expectedGenerationId:installed.generation!.id,
        fetchImpl:getPackageFetch(game), preferredLanguage:request.language,
        async readCachedFile(descriptor, fileId) {
          if (!descriptor.components.language?.entries?.some(entry => entry.id === request.language && entry.file === fileId)) return null;
          const {bytes, sha256} = descriptor.files[fileId];
          if (bytes == null || !sha256) return null;
          try {
            const cache = await globalThis.caches?.open(LANGUAGE_PACK_CACHE);
            const response = await cache?.match(languagePackCacheKey(game, request.language, sha256, baseUrl));
            if (!response?.ok) return null;
            const data = await response.arrayBuffer();
            return await packageObjectMatches({data}, bytes, sha256) ? data : null;
          } catch {return null;}
        }});
      if (result.generation.descriptor.revision !== published.revision) throw new Error('Downloaded Package does not match its publication');
      await installedChanged(game);
      request.onUpdateReady?.();
    })()
      .finally(() => {if (background.get(game) === task) background.delete(game);});
    background.set(game, task); return task;
  }
  return Object.freeze({acquire, importPackage, importFiles, originalFileNames, readSharedFont,reuseSharedFonts,
    getOriginalMusicTask: (game: GameId) => originalMusic.get(game)?.task,
    async stopOriginalMusic(game:GameId) {
      const owner=originalMusic.get(game);if (!owner) return;
      owner.controller.abort();await owner.task.done.catch(()=>{});
      if (originalMusic.get(game)===owner) originalMusic.delete(game);
    },
    cancelOriginalImports() {for (const {controller} of originalMusic.values()) controller.abort(); originalMusic.clear();},
    startBackgroundUpdate, baseUrl,catalogUrl, fetchImpl, getPackageFetch, languageNetwork: network, installPublished,
    readCurrent, getGameVersion, getPublication, getCatalogUrl, getMetadata: () => metadata.getSnapshot(), refreshInstalled: installedChanged});
}
export type PackageAcquisition = ReturnType<typeof createPackageAcquisition>;
