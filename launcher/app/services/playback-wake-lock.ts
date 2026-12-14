import type {SpectatorPlaybackState} from '../../src/launcher/spectator-playback.mts';
import type {RuntimeSnapshot} from './runtime';

/** Replay's file manager and the room's native preview aren't playback. */
export function playbackKeepsScreenAwake({playerOpen, replayViewer, th09NetworkOverlayOpen, runtime}: {
  playerOpen: boolean;
  replayViewer: boolean;
  th09NetworkOverlayOpen: boolean;
  runtime: Pick<RuntimeSnapshot, 'phase' | 'launched' | 'spectator' | 'error' | 'runtimeInfo'> | null;
}, spectator: Pick<SpectatorPlaybackState, 'paused' | 'seeking' | 'ended' | 'position' | 'edge'> | null): boolean {
  if (!playerOpen || th09NetworkOverlayOpen || !runtime?.launched || runtime.phase !== 'running' || runtime.error) return false;
  if (replayViewer) {
    const playback = runtime.runtimeInfo.playback;
    return !!playback && typeof playback === 'object' && 'path' in playback && typeof playback.path === 'string' &&
      ('seeking' in playback && playback.seeking === true ||
        !('paused' in playback && playback.paused === true || 'ended' in playback && playback.ended === true));
  }
  if (!runtime.spectator || runtime.runtimeInfo.spectatorMenu === true) return false;
  // Native live spectators can run without the shared timeline report (e.g. TH09).
  return !spectator || spectator.seeking || !spectator.paused && !(spectator.ended && spectator.position >= spectator.edge);
}

export function createPlaybackWakeLock(document: Document, wakeLock?: WakeLock) {
  let watching = false, revision = 0, pending = false, held: WakeLockSentinel | null = null;
  const wanted = () => watching && document.visibilityState === 'visible';

  function sync() {
    if (!wakeLock) return;
    if (!wanted()) {
      const previous = held;
      held = null;
      if (previous && !previous.released) void previous.release().catch(() => {});
      return;
    }
    if (pending || (held && !held.released)) return;
    pending = true;
    const requestedAt = revision;
    void wakeLock.request('screen').then(lock => {
      if (requestedAt === revision && wanted()) held = lock;
      else if (!lock.released) return lock.release();
    }).catch(() => {
      // Low-power modes and browser policies may deny a screen lock. Try again
      // on the next viewing or visibility change, not on every playback frame.
    }).finally(() => {
      pending = false;
      if (requestedAt !== revision) sync();
    });
  }

  const visibilityChanged = () => {revision++; sync();};
  if (wakeLock) document.addEventListener('visibilitychange', visibilityChanged);
  function setWatching(next: boolean) {
    if (watching === next) return;
    watching = next;
    visibilityChanged();
  }
  return {setWatching, dispose() {
    document.removeEventListener('visibilitychange', visibilityChanged);
    setWatching(false);
  }};
}
