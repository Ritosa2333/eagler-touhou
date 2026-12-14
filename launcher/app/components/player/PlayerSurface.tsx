import {bindReplayPracticePointer} from '../../services/replay-practice-pointer';
import {useLocale} from '../../i18n';
import {createContext, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefCallback} from 'react';
import {useWorkspaceViewport} from './use-workspace-viewport';
import {useWorkspaceLayout} from './workspace-layout';
import './replay-workspace.css';
import './workspace-viewport.css';
import './playback-fullscreen.css';
import './touch-corner.css';

/** Controls can compose inside the stage without moving or remounting the iframe. */
export const PlayerStage = createContext<HTMLDivElement | null>(null);
/** Main's one direct player/iframe. It is never keyed by route or product, and
 * touch editing only composes its workbench into this already existing stage. */
export function PlayerSurface({open, editing, replayWorkspace = false, roomWorkspace = false, roomGameplayKeyboard = false,
  gameplayTouchOpacity, gameplayTouchJoystick, preview = false, previewImage, onElement, onFrame, children}: {
  open: boolean; editing: boolean; replayWorkspace?: boolean; roomWorkspace?: boolean; roomGameplayKeyboard?: boolean; preview?: boolean; previewImage?: string; onElement: RefCallback<HTMLElement>;
  gameplayTouchOpacity?: number; gameplayTouchJoystick?: boolean;
  onFrame?: RefCallback<HTMLIFrameElement>; children?: ReactNode;
}) {
  const {t} = useLocale();
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const layout = useWorkspaceLayout(roomWorkspace ? 'room' : replayWorkspace ? 'replay' : undefined);
  useWorkspaceViewport(stage, roomWorkspace || replayWorkspace);
  useLayoutEffect(() => {
    const frame = stage?.querySelector('iframe');
    if (replayWorkspace && frame) return bindReplayPracticePointer(frame);
  }, [stage, replayWorkspace]);
  useLayoutEffect(() => {
    const frame = stage?.querySelector('iframe');
    // The room UI owns native focus during preview and spectating.
    if (!roomWorkspace || roomGameplayKeyboard || !frame) return;
    let listeners: AbortController | null = null;
    const block = (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      event.preventDefault(); event.stopImmediatePropagation();
    };
    const bind = () => {
      // A failed navigation can replace the old document with a browser error page.
      // Detach via the original signal while the new window may be inaccessible.
      listeners?.abort();
      const current = frame.contentDocument?.defaultView;
      if (!current) return;
      listeners = new current.AbortController();
      const options = {capture: true, signal: listeners.signal};
      current.addEventListener('keydown', block, options);
      current.addEventListener('keyup', block, options);
    };
    frame.addEventListener('load', bind); bind();
    return () => {frame.removeEventListener('load', bind); listeners?.abort();};
  }, [stage, roomWorkspace, roomGameplayKeyboard]);
  const gameplayTouch = gameplayTouchOpacity !== undefined;
  const style = {
    ...(previewImage && {'--touch-preview-image': previewImage}),
    ...(gameplayTouch && {'--touch-control-opacity': gameplayTouchOpacity}),
  } as CSSProperties;
  return <section ref={onElement} className={`player${open ? ' open' : ''}${replayWorkspace ? ' replay-workspace' : ''}${roomWorkspace ? ' room-workspace' : ''}${editing ? ' touch-preview touch-layout-edit' : preview ? ' touch-preview' : ''}${editing || gameplayTouch ? ' touch-enabled' : ''}${gameplayTouch && gameplayTouchJoystick ? ' touch-joystick-enabled' : ''}`} style={style}
    id="player" data-launcher-document="" data-workspace-compact={layout.compact || undefined}
    data-workspace-short-landscape={layout.shortLandscape || undefined}
    data-room-gameplay={roomWorkspace && roomGameplayKeyboard || undefined} aria-hidden={!open}>
    <PlayerStage value={stage}>{children}</PlayerStage>
    <div ref={setStage} className="player-stage" style={replayWorkspace || roomWorkspace ? undefined : {display: 'contents'}}>
      <div className="game-viewport" id="gameViewport"><iframe ref={onFrame} id="gameFrame" title={t('player.frameTitle')} allow="autoplay; fullscreen" tabIndex={roomWorkspace ? -1 : 0}/></div>
    </div>
  </section>;
}
