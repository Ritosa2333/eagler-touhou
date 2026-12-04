import type {CSSProperties} from 'react';
import {useLocale} from '../../i18n';
import type {Rating} from '../../services/ratings';
import './rating-text.css';

export function RatingText({player, mine, games}: {player?: Rating; mine?: Rating; games?: number}) {
  const {t, locale} = useLocale();
  const difference = player && mine && mine.group === player.group ? player.rating - mine.rating : 0;
  const excess = Math.max(0, Math.abs(difference) - (player?.interval ?? 0));
  const total = games ?? player?.games;
  return <>
    <strong className="rating-number" data-strength={excess ? difference > 0 ? 'higher' : 'lower' : undefined}
      style={excess ? {'--rating-tint': `${Math.min(100, excess / 3)}%`} as CSSProperties : undefined}>{player?.rating ?? '—'}</strong>
    {total !== undefined && <> {t('th09.ratingGames', {games: new Intl.NumberFormat(locale).format(total)})}</>}
  </>;
}
