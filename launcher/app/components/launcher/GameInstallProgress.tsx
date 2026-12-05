import {Download, X} from 'lucide-react';
import {useMemo, useSyncExternalStore, type ReactNode, type CSSProperties} from 'react';
import {PRODUCT_GAMES, type GameId} from '../../../src/contracts/product-catalog.mts';
import {localeHome} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {gameDownloadProgress, type GameDownload, type GameDownloads} from '../../models/game-downloads';
import {errorText} from '../../services/error-text';
import {isSlowDownload, transferClock} from '../../models/transfer';
import {shallowEqual, useStoreSelector} from '../../shared/react-store';
import {Button} from '../../ui/button';
import {LoadingActivity} from '../../ui/loading-activity';
import {Progress} from '../../ui/progress';
import {AppLink} from './AppLink';
import {bookGameArtwork} from './book-artwork';
import {LauncherBack} from './LauncherBack';
import {launcherSectionHref, useLauncherSection} from './launcher-sections';
import './game-install-progress.css';

type InstallProps = {downloads: GameDownloads; assetUrl(path: string): string};
type ImportAction = {onImport(job: GameDownload): void};

function formatBytes(bytes: number, numbers: Intl.NumberFormat) {
  const mib = bytes >= 1048576;
  const amount = numbers.format(mib ? bytes / 1048576 : Math.round(bytes / 1024));
  return `${amount} ${mib ? 'MiB' : 'KiB'}`;
}

const shortcutState = (value: ReturnType<GameDownloads['getSnapshot']>) => ({
  active: value.active, failure: value.failed.at(-1), pending: value.pending, ...gameDownloadProgress(value),
});

const activeInstallPercent = (value: ReturnType<GameDownloads['getSnapshot']>) =>
  value.active ? gameDownloadProgress(value).percent : null;

export function GameInstallSidebarProgress({downloads}: Pick<InstallProps, 'downloads'>) {
  const percent = useStoreSelector(downloads, activeInstallPercent);
  return percent === null ? null : <span className="book-sidebar-footer-progress">{percent}%</span>;
}

export function GameInstallShortcut({downloads, assetUrl, onImport}: InstallProps & ImportAction) {
  const section = useLauncherSection(), {locale, t} = useLocale();
  const {active, failure, pending, percent, speed} = useStoreSelector(downloads, shortcutState, shallowEqual);
  const numbers = useMemo(() => new Intl.NumberFormat(locale, {maximumFractionDigits: 1}), [locale]);
  const job = active ?? failure;
  if (!job || section === 'installs') return null;
  const progress = !active ? t('downloadTasks.failed') : percent === null ? t('transfer.preparingShort') : `${percent}%`;
  const rate = !active ? t('downloadTasks.title') : speed === null ? '—' : `${formatBytes(speed, numbers)}/s`;
  const slow = active && isSlowDownload(speed);
  const importJob = slow ? active : !active ? failure : null;
  return <div className="game-install-dock">
    {importJob && <p className="game-install-slow" role="status">{t('downloadTasks.slow')}{' '}
      <Button variant="link" className="inline h-auto p-0 align-baseline text-[13px] font-normal leading-[inherit] underline underline-offset-[3px]" onClick={() => onImport(importJob)}>{t('downloadTasks.importGame')}</Button>
    </p>}
    <Button asChild className="game-install-shortcut h-auto rounded-full bg-transparent p-0 text-foreground hover:bg-transparent" variant="ghost" size="lg">
    <AppLink href={launcherSectionHref(assetUrl(localeHome(locale)), 'installs')} rememberEntry
      title={t('downloadTasks.title')} aria-label={`${PRODUCT_GAMES[job.game].title} | ${progress} | ${rate}`}>
      <span className="game-install-orb-stack" aria-hidden="true">
        {pending.map(({game}, index) => <img key={game} className="game-install-queued-orb"
          style={{'--queue-index': Math.min(index + 1, 2)} as CSSProperties} src={bookGameArtwork(game)} alt=""/>)}
        <span className="game-install-orb" key={job.game} style={{'--download-progress': (percent ?? 0) / 100} as CSSProperties}>
          <img className="game-install-orb-remaining" src={bookGameArtwork(job.game)} alt=""/>
          <img className="game-install-orb-downloaded" src={bookGameArtwork(job.game)} alt=""/>
          <span className="game-install-shortcut-copy">
            <strong>{progress}</strong><span data-install-speed>{rate}</span>
          </span>
        </span>
        {pending.length > 0 && <span className="game-install-count">+{pending.length}</span>}
      </span>
    </AppLink>
  </Button>
  </div>;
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

function ActiveInstall({downloads, assetUrl, gameId, progress}: InstallProps & {
  gameId: GameId; progress: ReturnType<typeof gameDownloadProgress>;
}) {
  const {locale, t} = useLocale();
  const numbers = useMemo(() => new Intl.NumberFormat(locale, {maximumFractionDigits: 1}), [locale]);
  const game = PRODUCT_GAMES[gameId];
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
      gameId={active.game} progress={gameDownloadProgress(snapshot)}/>}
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
            <Button variant="outline" size="sm" onClick={() => onImport(job)}>{t('action.import')}</Button>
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
