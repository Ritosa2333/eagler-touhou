import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import {createPortal} from 'react-dom';
import {RotateCcw} from 'lucide-react';
import { gameIdForProduct, isMultiplayerProductId } from '../../src/contracts/product-catalog.mts';
import { multiplayerGuidePath } from '../../lib/multiplayer-guide.mjs';
import { withUiLanguage } from '../../src/launcher/i18n.mts';
import {DEFAULT_GAME_OPTIONS} from '../../src/launcher/game-preferences.mts';
import {readTh075RoomScore} from '../../src/launcher/th09-room-stats.mts';
import { RoomView } from '../components/room';
import {RoomRestartVote} from '../components/room/RoomRestartVote';
import {Button} from '../ui/controls';
import { RoomMusicInvite } from '../components/room/RoomMusic';
import type { BrowserSession } from './browser-session';
import { useLocale } from '../i18n';
import { useSurfaceNavigation } from '../navigation/surface-navigation';
import {SpectatorPlayback} from '../components/player/SpectatorPlayback';
import {SpectatorMatchScore} from '../components/player/SpectatorMatchScore';
import {GameSettingsPopover} from '../components/settings/GameAudioControls';
import {useRoomPauseVote} from './room-pause-vote';
import {RoomReplayResult, RoomReplayTransport} from '../components/player/ReplayTransport';
import type {ReplayPlaybackState} from '../components/player/ReplayWorkspace';

/** Room chrome and fullscreen share one permanent Player and room owner. */
export function RoomComposition({
  session,
  settingsClosing,
  workspaceVisible: roomWorkspace,
}: {
  session: BrowserSession;
  settingsClosing: boolean;
  workspaceVisible: boolean;
}) {
  const navigation = useSurfaceNavigation();
  const {t, locale} = useLocale();
  const guidePath = multiplayerGuidePath(navigation.productId && gameIdForProduct(navigation.productId));
  const transfer = useSyncExternalStore(
    session.transfer.subscribe,
    session.transfer.getSnapshot,
    session.transfer.getSnapshot,
  );
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const room = useSyncExternalStore(
    session.room.service.subscribe,
    session.room.service.getSnapshot,
    session.room.service.getSnapshot,
  );
  const settings = useSyncExternalStore(
    session.settings.subscribe,
    session.settings.getSnapshot,
    session.settings.getSnapshot,
  );
  const [workspace, setWorkspace] = useState<{host:HTMLElement;stage:HTMLElement;inlineTouch:boolean} | null>(null);
  const workspaceVisible = roomWorkspace && navigation.surface !== 'touch';
  const canReturnToRoom = state.runtime?.runtimeVariant === 'multiplayer' && state.runtime.roomReturnSupported;
  // The transformed viewport sits underneath the player's touch input surface.
  const usePlayerLayer = !workspaceVisible || workspace?.inlineTouch;
  const voteHost = usePlayerLayer ? workspace?.host : workspace?.stage.querySelector('.game-viewport');
  const localReplay = state.runtime?.runtimeInfo.playback as ReplayPlaybackState | undefined;
  const replayResult = state.runtime?.runtimeInfo.replayResult;
  const restartRoom = state.playerOpen && state.runtime?.launched && state.runtime.runtimeVariant === 'multiplayer' &&
    !state.replayViewer && !state.th09NetworkOverlayOpen && !replayResult && !localReplay?.inGameReview ? room.room : null;
  const canVote = room.connected && !room.launchBusy && restartRoom?.restartAvailable === true;
  const pause = useRoomPauseVote({runtime: session.getRuntime(), epoch: state.runtime?.epoch,
    enabled: !!restartRoom && room.seat !== null && state.runtime?.firstFrame === true && !state.runtime.spectator,
    canVote, serial: room.startSerial, requestVote: () => session.room.service.requestRestart()});
  const th075Score = room.product === 'th075mp' ? readTh075RoomScore(room.room?.seats) : undefined;
  const playback = localReplay?.inGameReview ? <RoomReplayTransport session={session} playback={localReplay}/> :
    state.runtime?.launched && replayResult ? <RoomReplayResult session={session} result={replayResult}/> :
    state.runtime?.launched && state.runtime.spectator
    ? state.runtime.game !== 'th09' ? <SpectatorPlayback session={session} score={th075Score?.wins}
      minutes={th075Score?.minutes}
      names={[room.room?.seats?.[0]?.name ?? '',room.room?.seats?.[1]?.name ?? '']}/>
      : room.room?.spectatorTimeline ? <SpectatorMatchScore
        wins={[room.room.seats?.[0]?.stats?.wins ?? 0,room.room.seats?.[1]?.stats?.wins ?? 0]}
        minutes={Math.max(...(room.room.seats ?? []).map(seat=>seat?.stats?.minutes ?? 0),0)}
        names={[room.room.seats?.[0]?.name ?? '',room.room.seats?.[1]?.name ?? '']}/> : null
    : null;
  useLayoutEffect(()=>{
    const host = document.getElementById('player'), stage = host?.querySelector<HTMLElement>('.player-stage');
    if (!host || !stage) return;
    const sync = () => {
      const inlineTouch = host.hasAttribute('data-room-touch');
      setWorkspace(current => current?.inlineTouch === inlineTouch ? current : {host, stage, inlineTouch});
    };
    sync();
    window.addEventListener('room-touch-surface-change', sync);
    return () => window.removeEventListener('room-touch-surface-change', sync);
  }, []);
  return <>
    <RoomView
      visible={workspaceVisible && !!navigation.productId && isMultiplayerProductId(navigation.productId)}
      service={session.room.service}
      quickChat={session.room.quickChat}
      decisions={session.decisions}
      products={session.metadata.getSnapshot().products.filter(isMultiplayerProductId)}
      music={session.room.music}
      network={session.room.network}
      context={{
        transfer,
        launched: state.runtime?.launched === true,
        previewReady: state.runtime?.roomPreview === true,
        th09NetworkOverlayOpen: state.th09NetworkOverlayOpen,
        launchStage: state.roomLaunchStage === 'runtime' ? 'preparing' : state.roomLaunchStage,
        checking: room.checkBusy && !(state.runtime?.launched && state.runtime.firstFrame) && !state.runtime?.error,
        touchEnabled: settings?.options.touchEnabled === true,
        touchMovementMode: settings?.options.touchMovementMode ?? DEFAULT_GAME_OPTIONS.touchMovementMode,
      }}
      assetUrl={(path) => new URL(path, session.baseUrl).href}
      onLeave={session.leaveRoom}
      onCopyRoomCode={session.copyRoomCode}
      guideHref={withUiLanguage(new URL(guidePath.slice(1), session.baseUrl).href, locale)}
      onOpenSettings={navigation.openRoomSettings}
      settingsOpen={navigation.roomSettingsOpen}
      settingsClosing={settingsClosing}
      workspaceHost={workspace?.host}
      workspaceStage={workspace?.stage}
      playbackControls={playback}
      playerSettings={state.runtime?.ready && (
        <GameSettingsPopover model={session.settings} preferences={session.preferences}
          exit={state.playerOpen && state.runtime.launched
            ? {label: t(canReturnToRoom ? state.runtime.spectator ? 'player.exitSpectating' : 'netplay.return' : 'player.leaveRoom'),
              onSelect: canReturnToRoom ? navigation.closeSurface : session.requestRoomLeave}
            : undefined}
        />
      )}
      onFullscreen={()=>{void session.togglePlayerFullscreen();}}
      reloadPending={state.roomReloadPending}
      onReloadResources={session.reloadRoomResources}
      onRestoreSettings={session.restoreRoomSettings}
      panel={
        navigation.roomPanel
          ? { kind: navigation.roomPanel, peerId: navigation.roomNetworkPeer }
          : null
      }
      onOpenPanel={navigation.openRoomPanel}
      onClosePanel={navigation.closeRoomPanel}
    />
    {voteHost && restartRoom && createPortal(<>
      {pause.open && <div className="room-pause-overlay">
        <section className="room-pause-menu" role="dialog" aria-label={t('spectator.pause')}>
          <h2>{t('spectator.pause')}</h2>
          <Button onClick={pause.resume}>{t('spectator.resume')}</Button>
          <Button disabled={!canVote} onClick={() => session.room.service.requestRestart()}>
            {t('room.restartTitle')} <kbd>R</kbd>
          </Button>
        </section>
      </div>}
      {restartRoom.restartVote && <RoomRestartVote vote={restartRoom.restartVote}
        deadline={restartRoom.restartVoteDeadline ?? 0} playerCount={restartRoom.playerCount}
        localSeat={room.seat} canVote={canVote} onRequest={()=>session.room.service.requestRestart()}
        onVote={(accept, id)=>session.room.service.requestRestart(accept, room.startSerial, id)}/>}
      {usePlayerLayer && room.seat !== null && canVote && !restartRoom.restartVote &&
        <Button variant="unstyled" className="room-restart-fullscreen" type="button" aria-label={t('room.restartRequest')}
          title={t('room.restartRequest')} onClick={()=>session.room.service.requestRestart()}><RotateCcw aria-hidden="true"/></Button>}
    </>,voteHost)}
    {room.room && session.room.music && navigation.surface !== 'touch' &&
      <RoomMusicInvite model={session.room.music} panelOpen={!!navigation.roomPanel} />}
  </>;
}
