import {descriptorGameVersion} from "../../package/game-version.mjs";
import {componentFileIds} from '../../package/package-generation.mjs';
import {pc98RequiredBlockFiles} from '../../package/pc98-block-selection.mjs';
import {fetchPublishedPackage, desiredFilesForPublishedPackage} from '../../package/package-launcher.mjs';
import {installPackageFromRemote} from '../../package/package-installer.mjs';
import {packageObjectMatches, readPackageObject} from '../../package/package-store.mjs';
import {linkAbortSignals} from './abort-signals';
import {PRODUCT_GAMES, type GameId, type ProductId} from '../../src/contracts/product-catalog.mts';
import type {SiteManifest} from '../../src/contracts/site-manifest.mts';
import {releaseCatalogEntryUrl, type ReleaseCatalog} from '../../src/contracts/release-catalog.mts';
import type {InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import type {MusicMode} from '../../src/launcher/game-preferences.mts';
import type {Translate} from '../i18n';
import {GameDataAcquisitionError} from './game-data-acquisition';
import {includesOggTrack, runtimeOggFileIds} from './game-music-selection';
import {checkPreparationAbort, preparationErrorText, type PackageAcquisition, type PreparationProgress, type OriginalMusicProgress} from './package-acquisition';

export function originalMusicProgress(state: OriginalMusicProgress, t: Translate): PreparationProgress {
  return {stage: 'music', message: '',
    presentation: {kind: 'music', mode: 'ogg', phase: 'converting', title: t('transfer.musicPreparing'),
      label: state.name || t('transfer.localOgg'), loaded: state.completed, total: state.total,
      statusText: `${state.completed} / ${state.total}`},
    ...(state.done && !state.error ? {completion: 'local-music' as const} : {})};
}

export const oggMusic = (mode: MusicMode) => mode === 'ogg-stream' || mode === 'ogg-full' || mode === 'ogg-akyu';
export const musicTransport = (mode: MusicMode): 'ogg' | 'midi' | 'none' => oggMusic(mode) ? 'ogg' : mode === 'midi' ? 'midi' : 'none';
export const musicModeLabel = (mode: MusicMode, t: Translate) => mode === 'midi' ? 'midi'
  : t(mode === 'ogg-stream' ? 'settings.music.oggStream' : mode === 'ogg-full' ? 'settings.music.oggFull'
    : mode === 'ogg-akyu' ? 'settings.music.akyu' : 'settings.music.none');

export async function ensurePC98Disks(generation: InstalledPackageGeneration | null, acquisition: PackageAcquisition,
  language: string, multiplayer: boolean, signal?: AbortSignal, replay = false): Promise<InstalledPackageGeneration | null> {
  if (!generation || !generation.descriptor.components?.['pc98-manifest']) return generation;
  const ids = pc98RequiredBlockFiles(generation.descriptor, {game: generation.game, language, multiplayer, replay});
  const valid = await Promise.all(ids.map(async id => {
    const file = generation.descriptor.files[id], objectId = generation.files[id]?.objectId;
    if (!file || !objectId || !file.sha256 || file.bytes == null) return false;
    return packageObjectMatches(await readPackageObject(objectId), file.bytes, file.sha256);
  }));
  checkPreparationAbort(signal);
  if (valid.every(Boolean)) return generation;
  const publication = await acquisition.getPublication(descriptorGameVersion(generation.descriptor), signal);
  const published = await fetchPublishedPackage(generation.game, {...publication, fetchImpl: acquisition.fetchImpl, signal});
  if (!published || JSON.stringify(published.descriptor) !== JSON.stringify(generation.descriptor)) throw new GameDataAcquisitionError('游戏磁盘资源版本不匹配，请更新游戏');
  const result = await installPackageFromRemote(published.descriptor, {descriptorUrl: published.descriptorUrl,
    expectedGenerationId: generation.id,
    desiredFileIds: current => {
      if (current.generation?.id !== generation.id) throw new Error('游戏安装已变化，请重新启动');
      return desiredFilesForPublishedPackage(published.descriptor, {current: current.generation, addFileIds: ids});
    },
    source: current => current.installation?.source === 'local' ? 'local' : 'remote',
    fetchImpl: acquisition.getPackageFetch(generation.game), signal});
  if (!ids.every(id => !!result.generation.files[id]?.objectId)) throw new GameDataAcquisitionError('游戏磁盘资源安装不完整');
  await acquisition.refreshInstalled(generation.game);
  return result.generation;
}

/** Upgrade only a newly required shared dependency. Existing DATA and selected
 * optional files must have identical content in the publication. */
export async function ensureRequiredSharedResources(generation: InstalledPackageGeneration | null,
  acquisition: PackageAcquisition, signal?: AbortSignal): Promise<InstalledPackageGeneration | null> {
  if (!generation) return generation;
  const product = PRODUCT_GAMES[generation.game], required = 'requiredShared' in product ? product.requiredShared : [];
  const initial=generation;
  const targets = new Set(initial.descriptor.base.files.filter(id => initial.files[id]?.objectId)
    .map(id => initial.descriptor.files[id]?.target));
  let missing = required.filter(path => !targets.has(path));
  if (!missing.length) return generation;
  if(acquisition.reuseSharedFonts) {
    generation=await acquisition.reuseSharedFonts(generation,missing,signal);
    missing=missing.filter(path=>!generation!.descriptor.base.files.some(id=>generation!.descriptor.files[id].target===path && generation!.files[id]?.objectId));
    if(!missing.length)return generation;
  }
  const publication = await acquisition.getPublication(descriptorGameVersion(generation.descriptor), signal);
  if (!publication.catalog?.games[generation.game]) return generation;
  const published = await fetchPublishedPackage(generation.game, {...publication, fetchImpl: acquisition.fetchImpl, signal});
  if (!published) return generation;
  const next = published.descriptor;
  const currentFiles = Object.keys(generation.files).filter(id => generation.files[id]?.objectId);
  const same = (id: string) => {
    const a = generation.descriptor.files[id], b = next.files[id];
    return a && b && a.target === b.target && a.bytes === b.bytes && a.sha256 && a.sha256 === b.sha256;
  };
  if (currentFiles.some(id => !same(id)) ||
      next.base.files.some(id => !generation.files[id]?.objectId && !missing.includes(next.files[id]?.target)) ||
      missing.some(path => !next.base.files.some(id => next.files[id]?.target === path))) {
    throw new GameDataAcquisitionError('安装包缺少运行所需的共享字体，请更新游戏资源');
  }
  const result = await installPackageFromRemote(next, {descriptorUrl: published.descriptorUrl,
    expectedGenerationId: generation.id,
    desiredFileIds: current => {
      if (current.generation?.id !== generation.id) throw new Error('游戏安装已变化，请重新启动');
      return desiredFilesForPublishedPackage(next, {current: current.generation});
    },
    source: current => current.installation?.source === 'local' ? 'local' : 'remote',
    fetchImpl: acquisition.getPackageFetch(generation.game), signal});
  checkPreparationAbort(signal);
  await acquisition.refreshInstalled(generation.game);
  return result.generation;
}
export function packageResourceIds(generation: InstalledPackageGeneration): string[] {
  const descriptor = generation.descriptor, runtimeOwned = new Set<string>();
  const runtimes = descriptor.runtimes || (descriptor.runtime ? {normal: descriptor.runtime} : {});
  for (const runtime of Object.values(runtimes)) for (const id of runtime.bootstrap || [runtime.entry]) if (id) runtimeOwned.add(id);
  const resourceIds = Object.keys(descriptor.components).filter(id => ['resource', 'pc98-disk'].includes(descriptor.components[id].type))
    .flatMap(id => componentFileIds(descriptor, id));
  return [...new Set([...descriptor.base.files, ...resourceIds])].filter(id => {
    const declaration = descriptor.files[id];
    return !!declaration && !runtimeOwned.has(id) && id !== descriptor.runtimeRequirement?.dataFile &&
      !!generation.files[id]?.objectId && !/\.(?:html|m?js|wasm)$/i.test(declaration.source || '');
  });
}
export function remoteRuntimeResources(generation: InstalledPackageGeneration | null, host: SiteManifest | null,
  catalog: ReleaseCatalog | null, catalogUrl: string, t: Translate) {
  // Main's built-in manifest defaults to hosted while metadata is unavailable.
  // A known Catalog can still supply a missing resource in that local-first path.
  if (!generation || (host && host.shared.resourceMode !== 'hosted') || !catalog?.games[generation.game]) return [];
  const ids = Object.keys(generation.descriptor.components).filter(id => generation.descriptor.components[id].type === 'resource')
    .flatMap(id => componentFileIds(generation.descriptor, id)).filter(id => !generation.files[id]?.objectId);
  if (!ids.length) return [];
  const descriptorUrl = releaseCatalogEntryUrl(catalogUrl, catalog, generation.game);
  if (!descriptorUrl) throw new Error(t('music.packageUrlInvalid'));
  return ids.map(id => {
    const declaration = generation.descriptor.files[id];
    if (!declaration || typeof declaration.source !== 'string' || typeof declaration.target !== 'string') throw new Error(t('music.packageResourceInvalid'));
    return {url: new URL(declaration.source, descriptorUrl).href, path: declaration.target, size: Number(declaration.bytes) || 0};
  });
}
export function sharedResources({game, generation, host, language, thprac, baseUrl, translate: t}: {
  game: GameId; generation: InstalledPackageGeneration | null; host: SiteManifest | null;
  language: string; thprac: boolean; baseUrl: string; translate: Translate;
}) {
  const product = PRODUCT_GAMES[game];
  if ('requiredShared' in product && product.requiredShared.length === 0) return [];
  const targets = new Set(generation?.descriptor.base.files.filter(id => !!generation.files[id]?.objectId).map(id => generation.descriptor.files[id]?.target) ?? []);
  const result: {url: string; path: string}[] = [];
  function add(path: string, source: unknown) {
    if (typeof source !== 'string' || !source) throw new GameDataAcquisitionError(generation
      ? t('package.missingRequiredResource', {resource: path.slice(1)}) : t('runtime.sharedFontManifestInvalid'));
    result.push({url: new URL(source, baseUrl).href, path});
  }
  if ((!('requiredShared' in product) ? language === 'ja' : product.requiredShared.some(path => path === '/msgothic.ttc')) && !targets.has('/msgothic.ttc')) add('/msgothic.ttc', host?.shared.vanillaFont);
  if ((language !== 'ja' || thprac) && !targets.has('/unifont.otf')) add('/unifont.otf', host?.shared.unicodeFont);
  return result;
}
export function remoteMusicResources(game: GameId, music: MusicMode, host: SiteManifest | null, baseUrl: string, t: Translate, productId: ProductId) {
  if (!oggMusic(music)) return [];
  if ('embeddedOgg' in PRODUCT_GAMES[game].musicRuntime && PRODUCT_GAMES[game].musicRuntime.embeddedOgg === true) return [];
  const pack = host?.games[game]?.music.ogg;
  if (!pack || !Array.isArray(pack.files)) throw new Error(t('music.manifestInvalid'));
  const mount = typeof pack.mount === 'string' ? pack.mount.replace(/\/$/, '') : '';
  const base = typeof pack.base === 'string' ? pack.base : './';
  return pack.files.flatMap((name, index) => {
    if (typeof name !== 'string' || !name || name.includes('/') || name.includes('\\')) throw new Error(t('music.fileNameInvalid'));
    if (!includesOggTrack(productId, name)) return [];
    const url = new URL(name, new URL(base, baseUrl));
    if (typeof pack.version === 'string' && pack.version) url.searchParams.set('v', pack.version);
    return {url: url.href, path: `${mount}/${name}`, size: Number(pack.sizes[index]) || 0};
  });
}
/** Main 5768–5815: up to the first two OGG objects gate startup. An unavailable
 * optional soundtrack chooses the launch-only MIDI sentinel, never rewrites prefs. */
export async function ensureOggStartup({generation, productId, music, acquisition, signal, downloadSignal, translate: t, onProgress, onWarning, onMusicDownloadActivity, completeSet = false}: {
  generation: InstalledPackageGeneration | null; music: MusicMode; acquisition: PackageAcquisition;
  productId?: ProductId;
  signal?: AbortSignal; downloadSignal?: AbortSignal; translate: Translate;
  onProgress?(progress: PreparationProgress): void; onWarning?(message: string): void;
  onMusicDownloadActivity?(active: boolean): void;
  completeSet?: boolean;
}): Promise<{generation: InstalledPackageGeneration | null; music: MusicMode}> {
  if (!generation || !oggMusic(music)) return {generation, music};
  const musicPolicy = PRODUCT_GAMES[generation.game].musicRuntime;
  const embedded = 'embeddedOgg' in musicPolicy && musicPolicy.embeddedOgg === true;
  if (embedded && music !== 'ogg-akyu') return {generation, music};
  const fallback: MusicMode = embedded ? 'ogg-stream' : PRODUCT_GAMES[generation.game].musicCapabilities?.midi === true ? 'midi' : 'none';
  checkPreparationAbort(signal);
  const declared = runtimeOggFileIds(generation.descriptor, productId);
  const initial = completeSet ? declared : declared.slice(0, 2);
  if (initial.length === 0) return {generation, music: fallback};
  if (initial.every(id => !!generation.files[id]?.objectId)) return {generation, music};
  const imported = acquisition.getOriginalMusicTask?.(generation.game);
  if (imported?.getSnapshot().generation?.descriptor.revision === generation.descriptor.revision) {
    const changed = () => onProgress?.(originalMusicProgress(imported.getSnapshot(), t));
    const unsubscribe = imported.subscribe?.(changed);
    try {changed(); return {generation: await imported.waitFor(initial, signal), music};}
    catch (error) {checkPreparationAbort(signal); onWarning?.(t('music.initialOggFailed', {reason: preparationErrorText(error)})); return {generation, music: fallback};}
    finally {unsubscribe?.();}
  }
  const metadata = acquisition.getMetadata(), gameVersion = descriptorGameVersion(generation.descriptor);
  let publication: Awaited<ReturnType<typeof acquisition.getPublication>>;
  try {publication = await acquisition.getPublication(gameVersion, signal);} catch {onWarning?.(t("music.initialOggIncomplete")); return {generation, music: fallback};}
  const {catalog, catalogUrl} = publication;
  if (metadata.siteManifest?.shared.resourceMode === 'import' || catalog?.games[generation.game]?.revision !== generation.descriptor.revision) {
    onWarning?.(t('music.initialOggIncomplete')); return {generation, music: fallback};
  }
  const linked = linkAbortSignals(signal, downloadSignal);
  try {
    onMusicDownloadActivity?.(true);
    onProgress?.({stage: 'music', message: t('music.preparingInitialOgg')});
    const result = await acquisition.installPublished(generation.game, {catalog, catalogUrl, gameVersion,
      addFileIds: initial, preserveLocalSource: true, expectedGenerationId: generation.id,
      signal: linked.signal,
      fetchImpl: acquisition.getPackageFetch(generation.game),
      onProgress: progress => onProgress?.({stage: 'music', message: t('music.preparingInitialOggProgress', {...progress}), completed: progress.completed, total: progress.total})});
    checkPreparationAbort(signal);
    if (!initial.every(id => !!result.generation.files[id]?.objectId)) throw new Error(t('music.initialOggPersistFailed'));
    // The running DATA stays pinned. A newer publication/current cannot be
    // silently attached as optional resources for an older native document.
    if (JSON.stringify(result.generation.descriptor) !== JSON.stringify(generation.descriptor) || generation.descriptor.base.files.some(id => JSON.stringify(result.generation.files[id]) !== JSON.stringify(generation.files[id]))) throw new Error(t('music.initialOggPersistFailed'));
    await acquisition.refreshInstalled(generation.game);
    return {generation: result.generation, music};
  } catch (error) {
    checkPreparationAbort(signal);
    if (!downloadSignal?.aborted && !(error instanceof Error && error.name === 'AbortError')) onWarning?.(t('music.initialOggFailed', {reason: preparationErrorText(error)}));
    return {generation, music: fallback};
  } finally {linked.dispose(); onMusicDownloadActivity?.(false);}
}
