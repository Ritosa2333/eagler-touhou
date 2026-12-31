import {useLocale} from '../../i18n';
import {loadoutGuide} from '../../models/loadout-guide';
import type {GameId} from '../../../src/contracts/product-catalog.mts';

export function RoomLoadoutGuide({game, loadout, difficulty}: {game: GameId; loadout: Parameters<typeof loadoutGuide>[1]; difficulty: number}) {
  const {t} = useLocale();
  const guide = loadoutGuide(game, loadout, difficulty);
  if (!guide) return null;
  return <section className="room-loadout-guide" aria-label={t('room.loadoutGuide.heading')}>
    <strong className="room-loadout-guide-heading">{t('room.loadoutGuide.heading')}</strong>
    <div className="room-loadout-guide-copy" aria-live="polite" aria-atomic="true">
      <p>{guide.label && <strong>{t(guide.label)}</strong>}{t(guide.summary)}</p>
      {guide.secondary && <p><strong>{t(guide.secondary.label)}</strong>{t(guide.secondary.summary)}</p>}
      {guide.coop && <p className="room-loadout-guide-coop">{t(guide.coop)}</p>}
    </div>
  </section>;
}
