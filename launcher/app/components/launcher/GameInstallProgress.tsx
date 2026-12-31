import {CircleAlert, Clock3, Download, X} from 'lucide-react';
import {useMemo, useSyncExternalStore, type ReactNode, type CSSProperties} from 'react';
import {PRODUCT_GAMES, type GameId} from '../../../src/contracts/product-catalog.mts';
import {localeHome} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {gameDownloadProgress, type GameDownload, type GameDownloads} from '../../models/game-downloads';
import {errorText} from '../../services/error-text';
import {isSlowDownload, transferClock} from '../../models/transfer';
import {useStoreSelector} from '../../shared/react-store';
import {Button} from '../../ui/button';
import {LoadingActivity} from '../../ui/loading-activity';
import {Progress} from '../../ui/progress';
import {bookGameArtwork} from './book-artwork';
import {LauncherBack} from './LauncherBack';
import './game-install-progress.css';

type InstallProps = {downloads: GameDownloads; assetUrl(path: string): string};
type ImportAction = {onImport(job: GameDownload): void};

function formatBytes(bytes: number, numbers: Intl.NumberFormat) {
  const mib = bytes >= 1048576;
  const amount = numbers.format(mib ? bytes / 1048576 : Math.round(bytes / 1024));
  return `${amount} ${mib ? 'MiB' : 'KiB'}`;
}

export function GameInstallSidebarProgress({downloads}: Pick<InstallProps, 'downloads'>) {
  const {t} = useLocale();
  const status = useStoreSelector(downloads, value => value.active
    ? gameDownloadProgress(value).percent ?? 'preparing'
    : value.failed.length ? 'failed' : null);
  if (status === null) return null;
  if (typeof status === 'number') return <span className="book-sidebar-footer-progress" data-percent={status}
    style={{'--download-progress': `${status}%`} as CSSProperties}>{status}%</span>;
  return <span className="book-sidebar-footer-progress">
    {status === 'failed' ? <CircleAlert aria-hidden="true"/> : <Clock3 aria-hidden="true"/>}
    <span className="visually-hidden">{t(status === 'failed' ? 'downloadTasks.failed' : 'transfer.preparingShort')}</span>
  </span>;
}

function CancelInstall({downloads, game}: {downloads: GameDownloads; game: GameId}) {
  const {t} = useLocale(), label = t('action.cancel');
  return <Button variant="ghost" size="icon" title={label}
    aria-label={`${label} | ${PRODUCT_GAMES[game].title}`} onClick={() => downloads.cancel(game)}>
    <X aria-hidden="true"/>
  </Button>;
}

const statusKeys = {
  preparing: 'transfer.preparingShort',
  waiting: 'transfer.waitingServer',
  receiving: 'downloadTasks.downloading',
  saving: 'downloadTasks.saving',
} as const;

function ActiveInstall({downloads, assetUrl, job, progress, onImport}: InstallProps & ImportAction & {
  job: GameDownload; progress: ReturnType<typeof gameDownloadProgress>;
}) {
  const {locale, t} = useLocale();
  const numbers = useMemo(() => new Intl.NumberFormat(locale, {maximumFractionDigits: 1}), [locale]);
  const gameId = job.game, game = PRODUCT_GAMES[gameId];
  const showScene = progress.percent === null && (progress.phase === 'preparing' || progress.phase === 'waiting');
  const status = t(statusKeys[progress.phase]);
  return <section className="game-install-active" data-download-active={gameId} aria-labelledby="game-install-active-title">
    <img className="game-install-cover" src={bookGameArtwork(gameId)} alt=""/>
    <div className="game-install-identity">
      <span className="book-work-number">{gameId}</span>
      <h3 id="game-install-active-title">{game.title}</h3>
      <p>{game.subtitle}</p>
    </div>
    <CancelInstall downloads={downloads} game={gameId}/>
    <div className="game-install-meter">
      {!showScene && <div className="game-install-meter-heading">
        <span data-install-phase={progress.phase}>{status}</span>
        {progress.percent !== null && <strong>{progress.percent}%</strong>}
      </div>}
      <Progress value={progress.percent} smooth aria-label={game.title}/>
      {(progress.total !== null || progress.loaded > 0 || progress.speed !== null) && <div className="game-install-meta">
        {(progress.total !== null || progress.loaded > 0) && <span>{formatBytes(progress.loaded, numbers)}
          {progress.total !== null && ` / ${formatBytes(progress.total, numbers)}`}</span>}
        {progress.speed !== null && <span data-install-speed>{formatBytes(progress.speed, numbers)}/s</span>}
        {progress.eta !== null && <span data-install-eta>{t('downloadTasks.eta', {time: transferClock(progress.eta)})}</span>}
      </div>}
      {isSlowDownload(progress.speed) && <p className="game-install-slow" role="status">
        {t('downloadTasks.slow')}{' '}
        <Button variant="link" className="h-auto p-0 align-baseline text-[13px] underline" data-install-trigger="" onClick={() => onImport(job)}>{t('downloadTasks.importGame')}</Button>
      </p>}
    </div>
    {showScene && <div className="game-install-wait">
      <LoadingActivity assetUrl={assetUrl} context="install" compact status={status}/>
    </div>}
  </section>;
}

function InstallTasks({downloads, assetUrl, onImport}: InstallProps & ImportAction) {
  const snapshot = useSyncExternalStore(downloads.subscribe, downloads.getSnapshot, downloads.getSnapshot);
  const {t} = useLocale();
  const {active, pending, failed} = snapshot;
  return <section className="game-install-tasks" aria-labelledby="game-install-tasks-heading">
    <h2 id="game-install-tasks-heading">{t('downloadTasks.title')}</h2>
    {active && <ActiveInstall key={active.game} downloads={downloads} assetUrl={assetUrl}
      job={active} onImport={onImport} progress={gameDownloadProgress(snapshot)}/>}
    {pending.length > 0 && <section className="game-install-group" aria-labelledby="game-install-queued-heading">
      <h3 id="game-install-queued-heading">{t('downloadTasks.queued')}</h3>
      <ol className="game-install-list">
        {pending.map(({game}, index) => <li key={game} data-download-queued={game}>
          <span className="game-install-order" aria-hidden="true">{index + 1}</span>
          <img className="game-install-cover" src={bookGameArtwork(game)} alt=""/>
          <strong>{PRODUCT_GAMES[game].title}</strong>
          <CancelInstall downloads={downloads} game={game}/>
        </li>)}
      </ol>
    </section>}
    {failed.length > 0 && <section className="game-install-group" aria-labelledby="game-install-failed-heading">
      <h3 id="game-install-failed-heading">{t('downloadTasks.failed')}</h3>
      <ul className="game-install-list">
        {failed.map(job => <li key={job.game} data-download-failed={job.game}>
          <img className="game-install-cover" src={bookGameArtwork(job.game)} alt=""/>
          <div className="game-install-failure-copy"><strong>{PRODUCT_GAMES[job.game].title}</strong>
            <p>{errorText(job.error, t) || t('downloadTasks.failed')}</p></div>
          <div className="game-install-failure-actions">
            <Button variant="outline" size="sm" onClick={() => downloads.retry(job.game)}>{t('action.retry')}</Button>
            <Button variant="outline" size="sm" data-install-trigger="" onClick={() => onImport(job)}>{t('action.import')}</Button>
          </div>
        </li>)}
      </ul>
    </section>}
    {!active && failed.length === 0 && <div className="game-install-empty" role="status">
      <Download aria-hidden="true"/><span>{t('downloadTasks.empty')}</span>
    </div>}
  </section>;
}

export function GameInstallPage({downloads, assetUrl, onImport, children}: InstallProps & ImportAction & {children: ReactNode}) {
  const {locale, t} = useLocale();
  return <main id="main" className="game-install-page" aria-labelledby="game-install-heading">
    <header className="game-install-header">
      <LauncherBack href={assetUrl(localeHome(locale))} returnToEntry replace/>
      <h1 id="game-install-heading">{t('downloadTasks.pageTitle')}</h1>
    </header>
    <InstallTasks downloads={downloads} assetUrl={assetUrl} onImport={onImport}/>
    <section className="game-install-group" aria-labelledby="game-install-add-ons-heading">
      <h2 id="game-install-add-ons-heading">{t('downloadTasks.addOns')}</h2>
      {children}
    </section>
  </main>;
}
