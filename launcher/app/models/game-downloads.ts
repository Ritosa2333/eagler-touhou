import type {GameId} from '../../src/contracts/product-catalog.mts';
import type {GameVersion} from '../../src/contracts/package-read-models.mts';
import type {NetworkActivitySnapshot} from '../../src/launcher/network-activity.mts';
import type {PackageInstallTotals} from '../../package/package-installer.mjs';

export interface GameDownload {game: GameId; version: GameVersion; music?: boolean; languages?: readonly string[]}
export interface GameDownloadFailure extends GameDownload {error: unknown}
interface DownloadSnapshot {
  active: GameDownload | null;
  requiredReady: boolean;
  pending: readonly GameDownload[];
  failed: readonly GameDownloadFailure[];
  cancelled: GameDownload | null;
  totals: PackageInstallTotals | null;
  task: NetworkActivitySnapshot['active'][number] | null;
  received: number;
}
export interface DownloadRun {
  signal: AbortSignal;
  onRequiredReady?(): void;
  onTotals(value: PackageInstallTotals): void;
  onNetwork(value: NetworkActivitySnapshot): void;
}
const idle: DownloadSnapshot = {active: null, requiredReady: false, pending: [], failed: [], cancelled: null, totals: null, task: null, received: 0};
const releaseToLaunch = new DOMException('Release installation for launch', 'AbortError');

/** Percent tracks all declared package bytes; readiness still belongs to the commit. */
export function gameDownloadProgress({task, totals, received}: DownloadSnapshot) {
  const language = task?.kind === 'language';
  // An explicit unknown package size cannot be inferred from a single file.
  const total = (language || !totals ? task?.total : totals.totalBytes) || null;
  const loaded = total === null ? received : Math.min(total, (language ? 0 : totals?.completedBytes ?? 0) + received);
  const elapsed = task ? task.updatedAt - task.startedAt : 0;
  const speed = task?.phase === 'receiving' && elapsed > 0 && task.loaded > 0 ? task.loaded * 1000 / elapsed : null;
  const phase = task ? task.phase === 'receiving' ? 'receiving' : 'waiting'
    : received > 0 || totals && totals.completed === totals.total ? 'saving' : 'preparing';
  return {
    loaded,
    total,
    // Do not call it complete before the package has been saved.
    percent: total && loaded > 0 ? Math.min(99, Math.floor(loaded / total * 100)) : null,
    speed,
    eta: total !== null && speed !== null && loaded < total ? (total - loaded) / speed : null,
    phase,
  } as const;
}

/** The launcher document owns the FIFO independently of its pages. */
export function createGameDownloads({download, onFailure}: {
  download(job: GameDownload, options: DownloadRun): Promise<void>;
  onFailure(job: GameDownload, error: unknown): void;
}) {
  let snapshot = idle, current: AbortController | null = null, disposed = false;
  let running:Promise<void>=Promise.resolve();
  const listeners = new Set<() => void>();
  function publish(value: DownloadSnapshot) {
    snapshot = value;
    for (const listener of listeners) listener();
  }
  function advance([job, ...pending]: readonly GameDownload[], failed: readonly GameDownloadFailure[], cancelled: GameDownload | null = null) {
    if (!job) {
      current = null;
      publish({...idle, failed, cancelled});
      return;
    }
    const controller = new AbortController();
    current = controller;
    publish({...idle, active: job, pending, failed, cancelled});
    running=run(job, controller);
  }
  async function run(job: GameDownload, controller: AbortController) {
    let failure: GameDownloadFailure | null = null;
    try {
      await download(job, {
        signal: controller.signal,
        onRequiredReady() {if (current === controller && !controller.signal.aborted) publish({...snapshot, requiredReady: true});},
        onTotals(totals) {
          if (current === controller && !controller.signal.aborted) publish({...snapshot, totals, received: 0});
        },
        onNetwork(network) {
          if (current !== controller || controller.signal.aborted) return;
          const task = network.active.find(item => item.kind !== 'descriptor') ?? null;
          publish({...snapshot, task, received: task?.loaded ?? snapshot.received});
        },
      });
    } catch (error) {
      if (!controller.signal.aborted) failure = {...job, error};
    } finally {
      if (!disposed) {
        const cancelled = controller.signal.aborted && controller.signal.reason !== releaseToLaunch ? job : null;
        advance(snapshot.pending, failure ? [...snapshot.failed, failure] : snapshot.failed, cancelled);
        if (failure) onFailure(job, failure.error);
      }
    }
  }
  function enqueue(job: GameDownload) {
    if (disposed || snapshot.active?.game === job.game || snapshot.pending.some(item => item.game === job.game)) return false;
    const failed = snapshot.failed.filter(item => item.game !== job.game);
    if (current) publish({...snapshot, failed, cancelled: null, pending: [...snapshot.pending, job]});
    else advance([job], failed);
    return true;
  }
  function cancelMatching(matches: (job: GameDownload) => boolean) {
    if (snapshot.active && matches(snapshot.active)) current?.abort();
    else {
      const cancelled = snapshot.pending.find(matches);
      if (cancelled) publish({...snapshot, cancelled, pending: snapshot.pending.filter(job => !matches(job))});
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    enqueue,
    async releaseForLaunch(game:GameId,version?:GameVersion) {
      if(snapshot.active?.game===game&&(!version||snapshot.active.version===version)){const settled=running;current?.abort(releaseToLaunch);await settled;}
      else publish({...snapshot,pending:snapshot.pending.filter(item=>item.game!==game||!!version&&item.version!==version)});
    },
    cancel(game: GameId) {cancelMatching(job => job.game === game);},
    cancelJob(job: GameDownload) {cancelMatching(candidate => candidate === job);},
    resolveFailure(job: GameDownload) {
      const failed = snapshot.failed.filter(item => item !== job);
      if (failed.length === snapshot.failed.length) return false;
      publish({...snapshot, failed});
      return true;
    },
    retry(game: GameId) {
      const failed = snapshot.failed.find(item => item.game === game);
      if (failed) {const {error: _, ...job} = failed; enqueue(job);}
    },
    dispose() {disposed = true; current?.abort(); current = null; listeners.clear(); snapshot = idle;},
  };
}
export type GameDownloads = ReturnType<typeof createGameDownloads>;
