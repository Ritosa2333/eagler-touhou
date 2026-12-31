import {BookButton} from '../launcher/BookButton';
import {useLocale} from '../../i18n';
import {useLayoutEffect, useRef} from 'react';
import {Clapperboard, Hash, Plus} from 'lucide-react';
import {playIconFeedback} from '../../ui/micro-motion';

/** Shared original lobby.html room actions, including its disabled boot state. */
export function LobbyRoomTools({disabled, loading = false, onCreate, onJoin, onRefresh, onReplay}: {
  disabled: boolean; loading?: boolean; onCreate?: () => void; onJoin?: () => void; onRefresh?: () => void; onReplay?: () => void;
}) {
  const {t} = useLocale();
  const clickAnimation = useRef<Animation | null>(null);
  useLayoutEffect(() => {if (loading) {clickAnimation.current?.cancel(); clickAnimation.current = null;}}, [loading]);

  return <>
    {onReplay && <BookButton variant="unstyled" className="lobby-button lobby-compact-replay" type="button"
      aria-label={t('lobby.watchReplay')} title={t('lobby.watchReplay')} onClick={onReplay}>
      <Clapperboard aria-hidden="true"/>
    </BookButton>}
    <BookButton variant="unstyled" className="lobby-button lobby-refresh" id="refreshRooms" type="button"
      aria-label={t('lobby.refresh')} title={t('lobby.refresh')} aria-busy={loading} data-loading={loading}
      onClick={event => {
        if (!loading) clickAnimation.current = playIconFeedback(event.currentTarget, 'refresh') ?? null;
        onRefresh?.();
      }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.16 7v5h-5M20 12a8 8 0 1 0-2.3 5.7"/></svg>
    </BookButton>
    <BookButton variant="unstyled" className="lobby-button lobby-secondary" id="codeButton" type="button" disabled={disabled}
      aria-label={t('lobby.byCode')} title={t('lobby.byCode')} onClick={onJoin}>
      <Hash aria-hidden="true"/><span>{t('directory.byCode')}</span><span>{t('directory.code')}</span>
    </BookButton>
    <BookButton variant="primary" className="lobby-button lobby-primary" id="createButton" type="button" disabled={disabled}
      aria-label={t('lobby.create')} title={t('lobby.create')} onClick={onCreate}>
      <Plus aria-hidden="true"/><span>{t('lobby.create')}</span>
    </BookButton>
  </>;
}
