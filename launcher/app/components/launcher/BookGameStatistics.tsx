import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {useLocation} from 'react-router';
import type {GameId} from '../../../src/contracts/product-catalog.mts';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {useAccountSession} from '../../services/account-session';
import {formatPlaytime, listCloudSaves, type CloudSaveList, type CloudSaveSnapshot, type SaveProgress} from '../../services/cloud-saves';
import {Button} from '../../ui/button';
import {AppLink} from './AppLink';
import {ClearMatrix} from './ClearMatrix';
import {SpellCardArchive} from './SpellCardArchive';

type LocalStatistics = {progress: SaveProgress[]; playtimeSeconds: number | null; playCount: number};
type LocalResult = {status: 'loading'} | {status: 'ready'; data: LocalStatistics | null} | {status: 'error'};
type LocalGame = 'th128' | 'th16' | 'th17';
function readLocalStatistics(game: LocalGame, language: string) {
  if (game === 'th128') return import('../../../../ports/th128/site/runtime/sound.mjs').then(module => module.readNativeLauncherStatistics());
  return import('../../services/windows-clear-records').then(module => module.readWindowsClearRecords(game, language));
}

type Result = {owner: string; data: CloudSaveList} | {owner: string; failed: true};
type StatisticsView = {owner?: string; local?: LocalResult; retryLocal?(): void} & (
  | {status: 'loading'}
  | {status: 'guest'}
  | {status: 'error'; retry(): void}
  | {status: 'ready'; save?: CloudSaveSnapshot});

/** One read for the open detail, shared across games and both presentations. */
export function useBookGameStatistics(game: GameId | undefined, runtimeLaunched = false, gameLanguage = 'ja'): StatisticsView | undefined {
  const localGame = game === 'th128' || game === 'th16' || game === 'th17' ? game : undefined;
  const language = localGame === 'th16' ? gameLanguage : 'ja';
  const [localResult, setLocal] = useState<{game: LocalGame; language: string; result: LocalResult}>();
  const refreshLocal = useRef<(() => void) | undefined>(undefined);
  const retryLocal = useCallback(() => refreshLocal.current?.(), []);
  useEffect(() => {
    if (!localGame || runtimeLaunched) return;
    let request = 0;
    const load = () => {
      const current = ++request;
      const update = (result: LocalResult) => {
        if (current === request) setLocal({game: localGame, language, result});
      };
      update({status: 'loading'});
      void readLocalStatistics(localGame, language).then(data => update({status: 'ready', data}), () => update({status: 'error'}));
    };
    const scoreChanged = (event: Event) => { if ((event as CustomEvent).detail === localGame) load(); };
    refreshLocal.current = load;
    window.addEventListener('local-score-change', scoreChanged);
    window.addEventListener('cloud-save-change', load);
    load();
    return () => {
      refreshLocal.current = undefined;
      ++request;
      window.removeEventListener('local-score-change', scoreChanged);
      window.removeEventListener('cloud-save-change', load);
    };
  }, [localGame, language, runtimeLaunched]);
  const local = localResult?.game === localGame && localResult?.language === language ? localResult.result : {status: 'loading'} as const;
  const localView = localGame ? {local, retryLocal} : {};
  const enabled = accountsEnabled && !!game;
  const {state: account, retry: retryAccount} = useAccountSession(enabled);
  const owner = account.status === 'member' ? account.user.username : undefined;
  const [result, setResult] = useState<Result>();
  const refresh = useRef<(() => void) | undefined>(undefined);
  const retry = useCallback(() => refresh.current?.(), []);
  useEffect(() => {
    if (!owner) {
      setResult(undefined);
      return;
    }
    let pending: AbortController | undefined;
    const load = () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setResult(previous => previous?.owner === owner && 'data' in previous ? previous : undefined);
      void listCloudSaves(controller.signal).then(data => {
        if (!controller.signal.aborted) setResult({owner, data});
      }, () => {
        if (!controller.signal.aborted) setResult({owner, failed: true});
      });
    };
    refresh.current = load;
    load();
    window.addEventListener('cloud-save-change', load);
    return () => {
      refresh.current = undefined;
      pending?.abort();
      window.removeEventListener('cloud-save-change', load);
    };
  }, [owner]);

  if (!enabled) return localGame ? {status: 'ready', ...localView} : undefined;
  if (account.status === 'guest') return {status: 'guest', ...localView};
  if (account.status === 'error') return {status: 'error', retry: retryAccount, ...localView};
  if (!owner || result?.owner !== owner) return {status: 'loading', owner, ...localView};
  if ('failed' in result) return {status: 'error', retry, owner, ...localView};
  const current = result.data.products.find(product => product.id === game && product.game === game && !product.multiplayer);
  const save = current && result.data.saves.find(entry =>
    entry.product === game && entry.statistics.game === game && entry.revision === current.revision);
  return {status: 'ready', save, owner, ...localView};
}

export function BookGameStatistics({game, view}: {game: GameId; view?: StatisticsView}) {
  const {locale, t} = useLocale();
  const {pathname, search, hash} = useLocation();
  const save = view?.status === 'ready' ? view.save : undefined;
  const statistics = save?.statistics;
  const local = view?.local;
  const localStatistics = local?.status === 'ready' ? local.data : null;
  const progress = localStatistics?.progress ?? statistics?.progress ?? [];
  const missing = t('cloudSave.unknownValue');
  const number = (value: number | null | undefined) => value == null ? missing : value.toLocaleString(locale);
  const bestScores = progress.flatMap(item => item.bestScore == null ? [] : [item.bestScore]);
  const bestScore = bestScores.length ? Math.max(...bestScores) : null;
  const clearedDifficulties = new Set(progress.filter(item => item.cleared).map(item => item.difficulty)).size;
  const playtime = localStatistics?.playtimeSeconds ?? statistics?.playtimeSeconds;
  let status: ReactNode;
  if (view?.status === 'loading') status = <p className="book-game-stats-message" role="status">{t('status.loading')}</p>;
  if (view?.status === 'guest') {
    const login = new URL(withUiLanguage('/login.html', locale), 'https://launcher.invalid');
    login.searchParams.set('next', pathname + search + hash);
    status = <div className="book-game-stats-message">
      <Button asChild variant="outline" size="sm"><AppLink href={login.pathname + login.search} rememberEntry>{t('account.login')}</AppLink></Button>
    </div>;
  }
  if (view?.status === 'error') status = <div className="book-game-stats-message">
    <p role="status">{t('cloudSave.statisticsFailed')}</p>
    <Button variant="outline" size="sm" onClick={view.retry}>{t('action.retry')}</Button>
  </div>;
  if (view?.status === 'ready' && !save) status = <p className="book-game-stats-message">{t('cloudSave.noSave')}</p>;
  if (local?.status === 'ready') status = undefined;
  if (local?.status === 'loading' && !statistics) status = <p className="book-game-stats-message" role="status">{t('status.loading')}</p>;
  if (local?.status === 'error' && !statistics) status = <div className="book-game-stats-message">
    <p role="status">{t('cloudSave.statisticsFailed')}</p>
    <Button variant="outline" size="sm" onClick={view?.retryLocal}>{t('action.retry')}</Button>
  </div>;
  return <section className="book-game-detail-statistics book-game-stats" data-statistics-game={game} data-cloud-record={!!save} aria-labelledby="bookGameStatistics">
    <div className="game-detail-section-heading">
      <h2 id="bookGameStatistics">{t('game.clearProgress')}</h2>
      {localStatistics && <span className="book-game-stats-source">{t('room.localDevice')}</span>}
      {save && !localStatistics && <span className="book-game-stats-source" title={new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(save.uploadedAt))}>
        {t('cloudSave.cloudUploaded')}
      </span>}
    </div>
    {local && <dl className="book-game-native-totals">
      <div><dt>{t('game.playtime')}</dt><dd>{playtime == null ? missing : formatPlaytime(playtime, locale)}</dd></div>
      <div><dt>{t('cloudSave.playCount')}</dt><dd>{number(localStatistics?.playCount ?? statistics?.playCount)}</dd></div>
      <div><dt>{t('game.bestScore')}</dt><dd>{number(bestScore)}</dd></div>
      <div><dt>{t('game.clearProgress')}</dt><dd>{number(progress.length ? clearedDifficulties : null)}</dd></div>
    </dl>}
    <ClearMatrix key={game} work={{game, progress}} renderDetails={game === 'th06' || game === 'th07' ? (selection, label) =>
      <SpellCardArchive game={game} cards={statistics?.spellCards} archive={statistics?.spellArchive}
        selection={selection} label={label}/> : undefined}/>
    {status}
  </section>;
}
