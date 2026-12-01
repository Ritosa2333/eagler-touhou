import {useSyncExternalStore} from 'react';

type Workspace = 'room' | 'replay';

function viewportMatch(query: string) {
  let media: MediaQueryList | undefined;
  const getMedia = () => media ??= window.matchMedia(query);
  return {
    subscribe(change: () => void) {
      const match = getMedia();
      match.addEventListener('change', change);
      return () => match.removeEventListener('change', change);
    },
    snapshot: () => getMedia().matches,
  };
}

// Some Android WebViews report a fine pointer even on touch-only screens.
const shortTouchLandscape = viewportMatch('(orientation: landscape) and (max-height: 560px) and (hover: none)');
const compact = {
  room: viewportMatch('(max-width: 760px), (max-width: 1000px) and (pointer: coarse)'),
  replay: viewportMatch('(orientation: portrait), (max-width: 760px)'),
};
const noMatch = {subscribe: () => () => {}, snapshot: () => false};

/** CSS and React composition share the same room and replay breakpoints. */
export function useWorkspaceLayout(workspace?: Workspace) {
  const size = workspace ? compact[workspace] : noMatch;
  const touch = workspace ? shortTouchLandscape : noMatch;
  const narrow = useSyncExternalStore(size.subscribe, size.snapshot, noMatch.snapshot);
  const shortLandscape = useSyncExternalStore(touch.subscribe, touch.snapshot, noMatch.snapshot);
  return {compact: narrow || shortLandscape, shortLandscape};
}
