import {ArrowLeft, Pause, Play, RotateCcw} from 'lucide-react';
import {useId, useState} from 'react';
import type {BrowserSession} from '../../session/browser-session';
import type {RuntimeReplayResult} from '../../../src/contracts/runtime-protocol.mts';
import {useLocale} from '../../i18n';
import {Button as UiButton} from '../../ui/controls';
import {MainSelect} from '../launcher/MainSelect';
import {ReplaySeekBar, replayClock} from './ReplaySeekBar';
import {FullscreenIcons} from './utility-icons';
import './replay-workspace.css';

export interface ReplayTransportState {
  path: string; frame: number; total: number; paused: boolean;
  seeking: boolean; target: number | null; rate: number; ended: boolean;
  roundStarts?: number[]; startFrame?: number; seekable?: boolean; rateControl?: boolean;
  stageStarts?: {frame: number; stage: number}[];
  perspective?: number; perspectives?: number;
}
export type ReplayControlAction = 'pause' | 'play' | 'seek' | 'rate' | 'perspective';
const rates = [.5, 1, 2, 4, 8, 0];

/** Presentation shared by the runtime workspace and its interactive handbook example. */
export function ReplayTransport({playback, fps = 60, busy = false, fullscreen = false, speedId, onControl, onToggleFullscreen, onExit}: {
  playback?: ReplayTransportState; busy?: boolean; fps?: number; fullscreen?: boolean; speedId?: string;
  onControl(action: ReplayControlAction, value?: number): void;
  onToggleFullscreen(): void;
  onExit?(): void;
}) {
  const {t} = useLocale(), id = useId(), start = playback?.startFrame ?? 0;
  const paused = playback?.paused || playback?.ended;
  return <section className="replay-transport" aria-label={t('replay.ui.transport')}>
    <div className="replay-transport-buttons">
      {onExit && <UiButton type="button" size="icon" className="replay-button" aria-label={t('player.exitPlayback')} disabled={busy} onClick={onExit}><ArrowLeft aria-hidden="true"/></UiButton>}
      <UiButton variant="primary" size="icon" type="button" className="replay-toggle replay-button" aria-label={t(paused ? 'replay.ui.play' : 'replay.ui.pause')} disabled={!playback || busy} onClick={() => onControl(paused ? 'play' : 'pause')}>
        {paused ? <Play aria-hidden="true"/> : <Pause aria-hidden="true"/>}
      </UiButton>
      <UiButton size="lg" type="button" className="replay-restart replay-button" aria-label={t('replay.ui.restart')} disabled={!playback || busy} onClick={() => onControl('seek', start)}><RotateCcw aria-hidden="true"/><span>{t('replay.ui.restart')}</span></UiButton>
      <div className="replay-speed"><MainSelect id={speedId ?? id} className="option-select" aria-label={t('replay.ui.speed')} value={playback?.rate ?? 1} disabled={!playback || busy || playback.rateControl === false} onChange={event => onControl('rate', Number(event.target.value))}>
        {rates.map(rate => <option key={rate} value={rate}>{rate ? `${rate}×` : t('replay.ui.fullSpeed')}</option>)}
      </MainSelect></div>
      {(playback?.perspectives === 2 || playback?.perspectives === 3) && <MainSelect id={id+'-perspective'} aria-label={t('replay.ui.perspective')} value={playback.perspective ?? 0} disabled={busy} onChange={event => onControl('perspective', Number(event.target.value))}>
        {[0, 1, 2].slice(0, playback.perspectives).map(seat => <option value={seat} key={seat}>P{seat + 1}</option>)}
      </MainSelect>}
    </div>
    <ReplaySeekBar key={`${playback?.path ?? ''}:${start}`} frame={Math.max(0, (playback?.frame ?? 0) - start)} total={Math.max(0, (playback?.total ?? 0) - start)} fps={fps} roundStarts={playback?.roundStarts} stageStarts={playback?.stageStarts} disabled={busy || !playback || playback.seekable === false} onSeek={target => onControl('seek', target + start)}/>
    <UiButton variant="icon" type="button" className="replay-fullscreen replay-button" aria-label={t('replay.ui.fullscreen')} onClick={onToggleFullscreen} data-fullscreen={fullscreen}><FullscreenIcons/></UiButton>
    <span className="replay-seek-status" role="status">{playback?.seeking ? t('replay.ui.seek', {time:replayClock(Math.max(0, (playback.target ?? 0) - start), fps)}) : playback?.ended ? t('replay.ui.ended') : ''}</span>
  </section>;
}

export function RoomReplayTransport({session,playback}: {session: BrowserSession; playback: ReplayTransportState}) {
  const [busy,setBusy] = useState(false);
  async function control(action: ReplayControlAction | 'close',value?: number) {
    if (busy) return;
    setBusy(true);
    try {await session.getRuntime()!.send('playback',{action,...(value === undefined ? {} : {value})});}
    catch (error) {session.reportError(error);}
    finally {setBusy(false);}
  }
  return <div className="replay-stage-controls"><ReplayTransport playback={playback} busy={busy}
    fullscreen={session.nativeTouch.isFullscreen()} onControl={(action,value)=>{void control(action,value);}}
    onToggleFullscreen={()=>{void session.togglePlayerFullscreen();}} onExit={()=>{void control('close');}}/></div>;
}

export function RoomReplayResult({session,result}: {session: BrowserSession; result: RuntimeReplayResult}) {
  const {t} = useLocale();
  const [busy,setBusy] = useState(false);
  const titles = {ended:'replay.resultEnded','time-limit':'replay.resultTimeLimit',cleared:'replay.resultCleared','team-over':'replay.resultTeamOver'} as const;
  async function act(action: Parameters<BrowserSession['controlRoomReplayResult']>[0]) {
    if (busy) return;
    setBusy(true);
    try {await session.controlRoomReplayResult(action);}
    catch (error) {session.reportError(error);}
    finally {setBusy(false);}
  }
  return <div className="replay-stage-controls"><section className="replay-transport" data-room-replay-result="">
    <strong role="status">{t(titles[result.reason] ?? titles.ended)}</strong>
    <div className="replay-transport-buttons">
      <UiButton type="button" data-replay-result-action="save" disabled={busy || !result.recording || result.saved} onClick={()=>void act('save')}>{t('action.save')}</UiButton>
      <UiButton type="button" data-replay-result-action="download" disabled={busy || !result.recording} onClick={()=>void act('download')}>{t('action.download')}</UiButton>
      <UiButton type="button" data-replay-result-action="review" disabled={busy || !result.recording} onClick={()=>void act('review')}>{t('action.watchReplay')}</UiButton>
      <UiButton type="button" data-replay-result-action="library" disabled={busy} onClick={()=>void act('library')}>{t('replay.ui.heading')}</UiButton>
      <UiButton type="button" data-replay-result-action="return" disabled={busy} onClick={()=>void session.requestRuntimeClose()}>{t('netplay.return')}</UiButton>
    </div>
  </section></div>;
}
