import {useEffect, useState} from 'react';
import {RotateCcw} from 'lucide-react';
import type {MultiplayerRestartVote} from '../../../src/launcher/multiplayer-lobby-snapshot.mts';
import {useLocale} from '../../i18n';
import {Button} from '../../ui/controls';

export function FullscreenRoomRestartButton({onRequest}: {onRequest(): void}) {
  const {t} = useLocale();
  const label = t('room.restartRequest');
  return <Button variant="unstyled" className="room-restart-fullscreen" data-touch-corner-action="" type="button"
    aria-label={label} title={label} onClick={onRequest}><RotateCcw aria-hidden="true"/></Button>;
}

export function RoomRestartVote({vote, deadline, playerCount, localSeat, canVote, onRequest, onVote}: {
  vote: MultiplayerRestartVote;
  deadline: number;
  playerCount: number;
  localSeat: number | null;
  canVote: boolean;
  onRequest(): void;
  onVote(accept: boolean, id: string): void;
}) {
  const {t} = useLocale();
  const timed = vote.status === 'voting' || vote.status === 'countdown';
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!timed) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [timed]);
  const seconds = Math.ceil(Math.max(0, Math.min(vote.remainingMs, deadline - now)) / 1000);
  const voted = localSeat !== null && vote.accepted.includes(localSeat);
  const status = vote.status === 'countdown' ? t('room.restartCountdown', {seconds}) :
    vote.status === 'rejected' ? t('room.restartRejected') :
    vote.status === 'expired' ? t('room.restartExpired') :
    vote.status === 'cancelled' ? t('room.restartCancelled') :
    t('room.restartVotes', {count: vote.accepted.length, total: playerCount});
  return <section className="room-restart-vote" aria-label={t('room.restartTitle')}>
    <strong>{t('room.restartTitle')}</strong>
    <span role="status">{status}</span>
    {vote.status === 'voting' && <div className="room-restart-vote-actions">
      {localSeat !== null && !voted && <>
        <Button size="sm" type="button" disabled={!canVote || !seconds} onClick={()=>onVote(false, vote.id)}>{t('room.restartReject')}</Button>
        <Button variant="primary" size="sm" type="button" disabled={!canVote || !seconds} onClick={()=>onVote(true, vote.id)}>{t('room.restartAccept')}</Button>
      </>}
      <span aria-hidden="true">{seconds}s</span>
    </div>}
    {!timed && localSeat !== null && canVote &&
      <Button size="sm" type="button" onClick={onRequest}>{t('room.restartRequest')}</Button>}
  </section>;
}
