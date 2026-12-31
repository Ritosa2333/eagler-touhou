import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import type {GameId} from '../../../src/contracts/product-catalog.mts';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {useAccountSession} from '../../services/account-session';
import {listCloudSaves, type CloudSaveList, type CloudSaveSnapshot, type SaveStatistics} from '../../services/cloud-saves';
import {useLocalScoreStatistics} from '../../services/local-score-statistics';
import {Button} from '../../ui/button';
import {ClearMatrix} from './ClearMatrix';
import {SpellCardArchive} from './SpellCardArchive';

type Result = {owner: string; data: CloudSaveList} | {owner: string; failed: true};
type StatisticsView = {owner?: string} & (
  | {status: 'loading'}
  | {status: 'error'; retry(): void}
  | {status: 'ready'; save?: CloudSaveSnapshot; statistics?: Pick<SaveStatistics, 'progress' | 'playtimeSeconds'> & Partial<Pick<SaveStatistics, 'spellCards' | 'spellArchive'>>});

/** One read for the open detail, shared across games and both presentations. */
export function useBookGameStatistics(game: GameId | undefined, progressVisited: boolean, runtimeLaunched = false, gameLanguage = 'ja'): StatisticsView | undefined {
  const local = useLocalScoreStatistics(progressVisited ? game : undefined, runtimeLaunched, gameLanguage);
  const enabled = accountsEnabled && !!game;
  const {state: account, retry: retryAccount} = useAccountSession(enabled);
  const [result, setResult] = useState<Result>();
  // The list belongs to the account; switching covers only changes which record is shown.
  const username = account.status === 'member' ? account.user.username : undefined;
  const owner = progressVisited || result?.owner === username ? username : undefined;
  const refresh = useRef<(() => void) | undefined>(undefined);
  const retry = useCallback(() => refresh.current?.(), []);
  useEffect(() => {
    if (!owner) {
      setResult(undefined);
      return;
    }
    let pending: AbortController | undefined;
    const load = (fresh = false) => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setResult(previous => previous?.owner === owner && 'data' in previous ? previous : undefined);
      void listCloudSaves(controller.signal, {fresh, owner}).then(data => {
        if (!controller.signal.aborted) setResult({owner, data});
      }, () => {
        if (!controller.signal.aborted) setResult({owner, failed: true});
      });
    };
    const changed = () => load(true);
    refresh.current = changed;
    load();
    window.addEventListener('cloud-save-change', changed);
    return () => {
      refresh.current = undefined;
      pending?.abort();
      window.removeEventListener('cloud-save-change', changed);
    };
  }, [owner]);

  if (!progressVisited) return undefined;
  if (owner && result?.owner === owner && 'data' in result) {
    const current = result.data.products.find(product => product.id === game && product.game === game && !product.multiplayer);
    const save = current && result.data.saves.find(entry =>
      entry.product === game && entry.statistics.game === game && entry.revision === current.revision);
    if (save) return {status: 'ready', owner, save, statistics: save.statistics};
  }
  if (local?.result.status === 'ready' && local.result.data) return {status: 'ready', owner, statistics: local.result.data};
  if (local?.result.status === 'loading') return {status: 'loading', owner};
  if (local?.result.status === 'error') return {status: 'error', owner, retry: local.retry};
  if (!enabled || account.status === 'guest') return undefined;
  if (account.status === 'error') return {status: 'error', retry: retryAccount};
  if (!owner || result?.owner !== owner) return {status: 'loading', owner};
  if ('failed' in result) return {status: 'error', retry, owner};
  return {status: 'ready', owner};
}

export function BookGameStatistics({game, view}: {game: GameId; view?: StatisticsView}) {
  const {locale, t} = useLocale();
  const save = view?.status === 'ready' ? view.save : undefined;
  const statistics = view?.status === 'ready' ? view.statistics : undefined;
  const progress = statistics?.progress ?? [];
  const hasArchive = (game === 'th06' || game === 'th07') && progress.length > 0;
  let status: ReactNode;
  if (view?.status === 'loading') status = <p className="book-game-stats-message" role="status">{t('status.loading')}</p>;
  if (view?.status === 'error') status = <div className="book-game-stats-message">
    <p role="status">{t('cloudSave.statisticsFailed')}</p>
    <Button variant="outline" size="sm" onClick={view.retry}>{t('action.retry')}</Button>
  </div>;
  if (view?.status === 'ready' && !statistics) status = <p className="book-game-stats-message">{t('cloudSave.noSave')}</p>;
  return <section className="book-game-detail-statistics book-game-stats" data-statistics-game={game} data-cloud-record={!!save} aria-labelledby="bookGameStatistics">
    {save && <span className="book-game-stats-source" title={new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(save.uploadedAt))}>
      {t('cloudSave.cloudUploaded')}
    </span>}
    <ClearMatrix key={game} work={{game, progress}} renderDetails={hasArchive ? (selection, label) =>
      <SpellCardArchive game={game} cards={statistics?.spellCards} archive={statistics?.spellArchive}
        selection={selection} label={label}/> : undefined}/>
    {!hasArchive && <section className="spell-archive">
      <header><h2>{t('game.spellCards')}</h2></header>
      {view?.status !== 'loading' && view?.status !== 'error' && <p>{t('game.noSpellStats')}</p>}
    </section>}
    {status}
  </section>;
}
