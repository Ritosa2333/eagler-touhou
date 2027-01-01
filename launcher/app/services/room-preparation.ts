import {installedGamePlayable} from './metadata';
import {gameIdForProduct} from '../../src/contracts/product-catalog.mts';
import {createNetworkActivityTracker, type NetworkActivitySnapshot} from '../../src/launcher/network-activity.mts';
import type {RuntimeDownloadProgress} from '../../src/contracts/runtime-generations.mts';
import {prepareRuntimeLaunch} from '../../src/launcher/runtime-launch.mts';
import type {Translate} from '../i18n';
import type {PackageAcquisition} from './package-acquisition';
import {packageNetworkMetadata} from './preparation-network';
import type {RoomOperationContext, RoomPreparationProgress, RoomPreparationReport} from './multiplayer-room';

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

/** Package-only install followed by current or agreed Multiplayer program preparation.
 * This adapter never starts a game, changes options, selects optional
 * music/language, or creates another Package Store. Room owner holds the task. */
export function createRoomPreparation(options: RoomPreparationOptions) {
  const {acquisition, translate: t} = options;
  const createTracker = options.dependencies?.createTracker ?? createNetworkActivityTracker;
  const prepareRuntime = options.dependencies?.prepareRuntime ?? prepareRuntimeLaunch;
  async function prepare(context: RoomOperationContext, report: RoomPreparationReport) {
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
      let installed = await acquisition.readCurrent(game, {gameVersion});
      if (!context.isCurrent()) return;
      const reinstalled = !installedGamePlayable(installed.generation, acquisition.getMetadata().siteManifest);
      if (context.checkingRestart) {
        if (!installed.generation || !await acquisition.canRestartWith(installed.generation, context.signal))
          throw new Error(t('room.resourcesUnavailable'));
      } else if (reinstalled) {
        report({status: 'preparing', stage, percent: null, error: '', title: t('room.preparingResources')}, 'reload');
        await options.requestInstallation(context, report);
        if (!context.isCurrent()) return;
        installed = await acquisition.readCurrent(game, {gameVersion});
        if (!installedGamePlayable(installed.generation, acquisition.getMetadata().siteManifest)) throw new DOMException(t('room.resourcesCancelled'), 'AbortError');
      }
      if (!context.isCurrent()) return;
      // Publication is a hint read; canonical committed generation stays authority.
      if (!context.checkingRestart) void acquisition.refreshInstalled(game).catch(() => {});
      stage = 'runtime';
      report({status: 'preparing', stage, percent: null, error: '', title: t('room.preparingRuntime')});
      if (!context.isCurrent()) return;
      const host = acquisition.getMetadata().siteManifest;
      if (!host) throw new Error(t('multiplayer.runtimeCheckFailed'));
      const runtime = host?.games[game]?.multiplayerRuntime;
      if (!runtime) throw new Error(t('multiplayer.runtimeCheckFailed'));
      const agreed = context.agreedGeneration;
      if (agreed !== undefined && !host.shared.runtimeManifest) throw new Error(t('multiplayer.runtimeCheckFailed'));
      let agreement: {runtimeGeneration: string} | undefined;
      if (typeof runtime === 'string' && host.shared.runtimeManifest) {
        let worker: RuntimeWorker | null = null;
        try {worker = await options.activeWorker();} catch {}
        if (!context.isCurrent()) return;
        const prepared = await prepareRuntime(runtime, {
          worker: worker ?? undefined, baseUrl: options.baseUrl, fetchImpl: acquisition.fetchImpl,
          requireCurrent: true, onProgress: programProgress,
          ...(agreed !== undefined ? {expectedGeneration: agreed, agreedRoom: true} : {}),
        });
        if (!context.isCurrent()) return;
        if (agreed !== undefined && prepared.generation !== agreed) throw new Error(t('multiplayer.runtimeVersionMismatch'));
        agreement = {runtimeGeneration: prepared.generation};
      }
      if (context.checkingRestart) {
        // A different tab can commit a replacement during either the program or file checks.
        let checked = installed.generation;
        for (;;) {
          const {generation} = await acquisition.readCurrent(game, {gameVersion});
          if (!context.isCurrent()) return;
          if (!generation || gameVersion !== acquisition.getGameVersion(game)) throw new Error(t('room.resourcesUnavailable'));
          if (generation.id === checked?.id) break;
          if (!await acquisition.canRestartWith(generation, context.signal)) throw new Error(t('room.resourcesUnavailable'));
          if (!context.isCurrent()) return;
          checked = generation;
        }
      }
      return {agreement, reinstalled};
    } finally {
      context.signal.removeEventListener('abort', finish);
      finish();
    }
  }
  return Object.freeze({prepare});
}
