import {ArrowLeft, ChartColumn, CloudCheck, Disc3, Folder, Gamepad2, SlidersHorizontal} from 'lucide-react';
import {useLayoutEffect, useRef, useSyncExternalStore, type ReactNode} from 'react';
import {useLocale} from '../../i18n';
import {Button} from '../../ui/button';
import {animateBookCover, changeBookCover, moveBook} from './book-cover-motion';
import {bookArtwork} from './book-artwork';
import {JewelCover} from './JewelCover';
import {BOOK_PREFERENCES_EVENT, bookLastPlayed} from './book-preferences';
import {compareWorkNumbers, type LibraryProduct} from './products';
import './game-detail-chrome.css';

function subscribePreferences(update: () => void) {
  window.addEventListener(BOOK_PREFERENCES_EVENT, update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener(BOOK_PREFERENCES_EVENT, update);
    window.removeEventListener('storage', update);
  };
}

const pages = [
  {page: 'overview', label: 'game.overview', icon: Disc3, id: 'gameOverviewOpen'},
  {page: 'progress', label: 'game.progress', icon: ChartColumn, id: 'gameProgressOpen'},
  {page: 'files', label: 'game.files', icon: Folder, id: 'gameFilesOpen'},
  {page: 'settings', label: 'settings.title', icon: SlidersHorizontal, id: 'gameSettingsOpen'},
] as const;

export type GameDetailPage = typeof pages[number]['page'];
export interface GameDetailProps {
  product: LibraryProduct;
  actions?: ReactNode;
  files?: ReactNode;
  children?: ReactNode;
  statistics?: ReactNode;
  friends?: ReactNode;
  playtime?: number | null;
  saved: boolean;
  page: GameDetailPage;
  setPage(page: GameDetailPage): void;
  onBack(): void;
  onSwipe(direction: -1 | 1): void;
}

export function GameDetailChrome({product, actions, files, children, statistics, friends, playtime, saved,
  page, setPage, onBack, onSwipe, mobile}: GameDetailProps & {mobile?: boolean}) {
  const {t} = useLocale();
  const {portCredit} = product;
  const cover = bookArtwork(product);
  const overview = page === 'overview';
  const Heading = mobile ? 'h1' : 'h2';
  const art = useRef<HTMLDivElement>(null);
  const previous = useRef(page);
  const source = useRef<DOMRect | null>(null);
  const tools = useRef<HTMLFieldSetElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLImageElement>(null);
  const lastWork = useRef(product);
  const swipe = useRef<-1 | 1 | null>(null);
  useLayoutEffect(() => {
    const before = lastWork.current;
    if (before.id === product.id) return;
    lastWork.current = product;
    const direction = swipe.current ?? (Math.sign(compareWorkNumbers(product, before)) || 1);
    swipe.current = null;
    if (art.current && content.current) {
      return changeBookCover(art.current, content.current, backdrop.current, bookArtwork(before), direction);
    }
  }, [product]);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = page;
    if (before === page) return;
    if (page === 'overview') {
      tools.current?.querySelector<HTMLButtonElement>(`[data-detail-page="${before}"]`)?.focus({preventScroll:true});
    }
    const start = source.current;
    source.current = null;
    const node = art.current;
    const resize = node && start && animateBookCover(node, start, node.getBoundingClientRect(), 'resize');
    const fade = content.current && moveBook(content.current, {opacity:['.15','1']}, 175);
    return () => {resize?.cancel(); fade?.cancel();};
  }, [page]);
  function show(target: GameDetailPage) {
    if (target === page) return;
    source.current = art.current?.getBoundingClientRect() ?? null;
    setPage(target);
  }
  return <div className={`game-detail-hero ${mobile ? 'mobile-game-hero' : 'book-game-detail-hero'}`} data-page={page}>
    {cover && <div className="game-detail-drape" aria-hidden="true">
      <img ref={backdrop} key={cover} className="game-detail-backdrop" src={cover} alt="" decoding="async"/>
    </div>}
    <div className={mobile ? 'game-detail-toolbar mobile-game-toolbar' : 'game-detail-toolbar'}>
      {(mobile || !overview) && <Button variant="ghost" size="icon" id="libraryBack"
        className={mobile ? 'mobile-game-back' : 'book-game-settings-back'}
        onClick={() => overview ? onBack() : show('overview')} aria-label={t(overview ? 'library.back' : 'game.backToDetail')}>
        <ArrowLeft aria-hidden="true"/>
      </Button>}
    </div>
    <div className="game-detail-stage">
      <div ref={art} className="game-detail-cover">
        {cover ? <JewelCover variant="detail" loading="eager" src={cover} alt={product.title}
          gameId={product.gameId} subtitle={product.subtitle} onSwipe={direction => {swipe.current = direction; onSwipe(direction);}}/> : <Gamepad2/>}
      </div>
      <div className="game-detail-copy" ref={content}>
        <div className="game-detail-description" hidden={!overview} inert={!overview}>
          <Heading id="gameTitle" tabIndex={-1}>{product.title}</Heading>
          <span id="gameId" hidden data-game={product.gameId}>{product.gameId}</span>
          {product.subtitle && <p className="game-detail-subtitle">{product.subtitle}</p>}
          {portCredit && <p className="game-detail-credit">
            <a className="underline" href={portCredit.url} target="_blank" rel="noopener noreferrer">{portCredit.project}</a>
            {' '}{portCredit.notice}
          </p>}
          <div className={mobile ? 'mobile-game-actions' : 'book-game-detail-actions'}>
            {actions}
          </div>
        </div>
        <section hidden={page !== 'progress'} inert={page !== 'progress'} className="game-detail-subpage" aria-labelledby="bookGameStatistics">
          <Heading id="bookGameStatistics">{t('game.clearProgress')}</Heading>
          {statistics && <div className={mobile ? 'mobile-game-progress' : 'book-game-detail-content'}>
            <GameDetailMetrics productId={product.id} playtime={playtime} saved={saved}/>
            {statistics}
            {friends}
          </div>}
        </section>
        {page === 'files' && <section className="game-detail-subpage" aria-labelledby="bookGameFiles">
          <Heading id="bookGameFiles">{t('localResources.entry')}</Heading>
          <div className="game-detail-files">{files}</div>
        </section>}
        <section hidden={page !== 'settings'} inert={page !== 'settings'} aria-labelledby="bookGameSettings"
          className={`game-detail-subpage game-settings-page ${mobile ? 'mobile-game-settings' : 'book-game-detail-settings'}`}>
          <Heading id="bookGameSettings">{t('game.settings')}</Heading>
          {children}
        </section>
      </div>
      <fieldset className="game-detail-tools" ref={tools} aria-label={product.title}>
        {pages.map(({page: target, label, icon: Icon, id}) =>
          <Button variant="ghost" key={target} data-detail-page={target} id={id} aria-pressed={page === target}
            disabled={target === 'files' && !files} onClick={() => show(target)}>
            <Icon aria-hidden="true"/>{t(label)}
          </Button>)}
      </fieldset>
    </div>
  </div>;
}

function GameDetailMetrics({productId, playtime, saved}: {productId: string; playtime?: number | null; saved: boolean}) {
  const {locale, t} = useLocale();
  const lastPlayed = useSyncExternalStore(subscribePreferences, () => bookLastPlayed(productId), () => undefined);
  const hours = playtime == null ? '—' : new Intl.NumberFormat(locale, {
    style:'unit', unit:'hour', maximumFractionDigits:1,
  }).formatToParts(playtime / 3600).map((part, index, parts) =>
    part.type === 'unit' && index > 0 && parts[index - 1]?.type !== 'literal' ? ` ${part.value}` : part.value
  ).join('');
  return <div className="game-detail-metrics">
    {saved && <CloudCheck role="img" aria-label={t('cloudSave.title')}/>}
    <dl>
      <div><dt>{t('game.lastPlayed')}</dt><dd>{lastPlayed ?
        new Intl.DateTimeFormat(locale,{month:'short',day:'numeric'}).format(lastPlayed) : '—'}</dd></div>
      <div><dt>{t('game.playtime')}</dt><dd>{hours}</dd></div>
    </dl>
  </div>;
}
