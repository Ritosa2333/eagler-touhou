import {installedGamePlayable} from './metadata';
import {usesLazyResources, resourcePreparationModes} from './resource-preparation';
import {gameIdForProduct} from '../../src/contracts/product-catalog.mts';
import {createNetworkActivityTracker, type NetworkActivitySnapshot} from '../../src/launcher/network-activity.mts';
import type {RuntimeDownloadProgress} from '../../src/contracts/runtime-generations.mts';
import {prepareRuntimeLaunch} from '../../src/launcher/runtime-launch.mts';
import type {Translate} from '../i18n';
import type {PackageAcquisition} from './package-acquisition';
import {packageNetworkMetadata} from './preparation-network';
import type {RoomOperationContext, RoomPreparationProgress} from './multiplayer-room';

type RuntimeWorker = Exclude<NonNullable<Parameters<typeof prepareRuntimeLaunch>[1]>['worker'], PromiseLike<unknown> | null | undefined>;
export interface RoomPreparationOptions {
  acquisition: PackageAcquisition;
  requestInstallation(context: RoomOperationContext, report: (value: RoomPreparationProgress) => void): Promise<void>;
  metadataReady(): Promise<unknown>;
  baseUrl: string;
  translate: Translate;
  /** Prefer this deployment's worker. The shared helper can also establish the
   * runtime-only authority or verify immutable HTTP when caching is unavailable. */
  activeWorker(): Promise<RuntimeWorker | null>;
  network?: ReturnType<typeof createNetworkActivityTracker>;
  dependencies?: {
    createTracker?: typeof createNetworkActivityTracker;
    prepareRuntime?: typeof prepareRuntimeLaunch;
  };
}

/** Package-only install followed by current Multiplayer program preparation.
 * This adapter never starts a game, changes options, selects optional
 * music/language, or creates another Package Store. Room owner holds the task. */
export function createRoomPreparation(options: RoomPreparationOptions) {
  const {acquisition, translate: t} = options;
  const createTracker = options.dependencies?.createTracker ?? createNetworkActivityTracker;
  const prepareRuntime = options.dependencies?.prepareRuntime ?? prepareRuntimeLaunch;
  async function prepare(context: RoomOperationContext, report: (value: RoomPreparationProgress) => void): Promise<{runtimeGeneration: string} | void> {
    const game = gameIdForProduct(context.product);
    let stage: 'package' | 'runtime' = 'package';
    let finished = false;
    const reportNetwork = (snapshot: NetworkActivitySnapshot) => {
      if (finished || !context.isCurrent()) return;
      // Original UI and wire use the last active request, not the aggregate.
      const active = snapshot.active.at(-1), loaded = active?.loaded || 0, total = active?.total || 0;
      report({status: 'preparing', stage, percent: total > 0 ? Math.min(100, loaded / total * 100) : null,
        error: '', loaded, total, title: active?.title || t(stage === 'package' ? 'room.preparingResources' : 'room.preparingRuntime')});
    };
    const tracker = options.network ?? createTracker({fetchImpl: acquisition.fetchImpl, onChange: reportNetwork});
    const unsubscribe = options.network?.subscribe(reportNetwork);
    const programTransfers = new Map<string, string>();
    const finish = () => {
      finished = true;
      unsubscribe?.();
      for (const id of programTransfers.values()) tracker.finish(id);
      programTransfers.clear();
    };
    const programProgress = (progress: RuntimeDownloadProgress) => {
      if (finished || !context.isCurrent()) return;
      const current = programTransfers.get(progress.path);
      if (progress.phase === 'complete' || progress.phase === 'failed') {
        if (current) {tracker.finish(current); programTransfers.delete(progress.path);}
        return;
      }
      const url = new URL(progress.path, options.baseUrl);
      if (current) tracker.update(current, progress);
      else programTransfers.set(progress.path, tracker.begin({
        ...packageNetworkMetadata(game, url, options.baseUrl, t), url: url.href,
        phase: progress.phase, loaded: progress.loaded, total: progress.total,
      }));
    };
    context.signal.addEventListener('abort', finish, {once: true});
    try {
      if (!acquisition.getMetadata().siteManifest) {try {await options.metadataReady();} catch {}}
      if (!context.isCurrent()) return;
      const gameVersion = acquisition.getGameVersion(game);
      if (!resourcePreparationModes(context.product, acquisition.getMetadata().siteManifest).length) throw Error(t('room.resourcesUnavailable'));
      let installed = await acquisition.readCurrent(game, {gameVersion});
      if (!context.isCurrent()) return;
      const lazy = () => gameVersion === 'original' && usesLazyResources(context.product, acquisition.getMetadata().siteManifest, installed, acquisition.getResourceMode?.(context.product));
      if (!lazy() &&
          !installedGamePlayable(installed.generation, acquisition.getMetadata().siteManifest)) {
        await options.requestInstallation(context, report);
        if (!context.isCurrent()) return;
        installed = await acquisition.readCurrent(game, {gameVersion});
        if (!lazy() && !installedGamePlayable(installed.generation, acquisition.getMetadata().siteManifest)) throw new DOMException(t('room.resourcesCancelled'), 'AbortError');
      }
      if (!context.isCurrent()) return;
      // Publication is a hint read; canonical committed generation stays authority.
      void acquisition.refreshInstalled(game).catch(() => {});
      stage = 'runtime';
      report({status: 'preparing', stage, percent: null, error: '', title: t('room.preparingRuntime')});
      if (!context.isCurrent()) return;
      const host = acquisition.getMetadata().siteManifest;
      if (!host) throw new Error(t('multiplayer.runtimeCheckFailed'));
      const runtime = host?.games[game]?.multiplayerRuntime;
      if (!runtime) throw new Error(t('multiplayer.runtimeCheckFailed'));
      if (typeof runtime === 'string' && runtime && host?.shared.runtimeManifest) {
        let worker: RuntimeWorker | null = null;
        try {worker = await options.activeWorker();} catch {}
        if (!context.isCurrent()) return;
        const prepared = await prepareRuntime(runtime, {worker: worker ?? undefined, baseUrl: options.baseUrl, fetchImpl: acquisition.fetchImpl, requireCurrent: true, onProgress: programProgress});
        if (context.isCurrent()) return {runtimeGeneration: prepared.generation};
      }
      // The owning room service publishes ready only after this real task resolves
      // and its epoch/abort check still passes.
      } finally {
      context.signal.removeEventListener('abort', finish);
      finish();
    }
  }
  return Object.freeze({prepare});
}
