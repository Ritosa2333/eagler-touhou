import { Activity, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { createPortal } from 'react-dom';
import {
  Search,
  Star,
  Grid2X2,
  List,
  ArrowUpDown,
  ChevronDown,
  Play,
  X,
  Monitor,
  Puzzle,
  Disc3,
  Download,
  Shapes,
} from 'lucide-react';
import { Button } from '../../ui/button';
import {ActionMenuItem} from '../../ui/action-menu';
import {Popover, PopoverContent, PopoverTrigger, PopoverClose} from '../../ui/popover';
import { Skeleton } from '../../ui/skeleton';
import { ChoiceGroup, ChoiceItem } from '../../ui/choice-group';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../../ui/select';
import { Toolbar } from '../../ui/toolbar';
import {animateBookCover, moveBook, returnBookCover, revealBookBackground} from './book-cover-motion';
import { useLocale } from '../../i18n';
import { useOptionsTarget } from './options-ownership';
import type { LibraryCardsProps } from './LibraryCards';
import { bookWorkCategories, type LibraryProduct } from './products';
import {
  BOOK_PREFERENCES_EVENT,
  filterBookProducts,
  readBookPreference,
  writeBookPreference,
  stringArray,
  type BookCategory,
} from './book-preferences';
import { bookArtwork } from './book-artwork';
import {ContextMenu} from '@base-ui/react/context-menu';
import { BookWorkNumber } from './BookWorkNumber';
import {BookGameRail, BookGameGroups, navigateBookGroups, type BookGameGroupsProps} from './BookGameRail';
import {BookRailGameIdentity} from './BookRailGameIdentity';
import {JewelCover} from './JewelCover';
import {LibrarySearch} from './LibrarySearch';
import {useContentMotion} from '../../ui/use-surface-motion';
import {useLibraryMotion} from './use-library-motion';
import {useBookDisclosures} from './use-book-disclosures';
import {AppLink} from './AppLink';
import {launcherSectionHref} from './launcher-sections';

export interface BookLibraryProps extends Omit<LibraryCardsProps, 'variant' | 'lobbyLink' | 'inert'> {
  homeHref: string;
  compact?: boolean;
  mobileSearchTarget?: HTMLElement | null;
  installProgress?: ReactNode;
  detail?: ReactNode;
  onBrowse?: () => void;
  onQuickStart?(id: string): void;
  onListChange?(products: readonly LibraryProduct[]): void;
}
const categories: { id: BookCategory; Icon: typeof Grid2X2 }[] = [
  { id: 'all', Icon: Grid2X2 },
  { id: 'favorites', Icon: Star },
  { id: 'windows', Icon: Monitor },
  { id: 'spin-off', Icon: Puzzle },
  { id: 'pc98', Icon: Disc3 },
  { id: 'doujin', Icon: Shapes },
];
const defaultDisclosures = {windows: true};

/** Product membership, settings activation and persistence stay with their existing owners. */
export function BookLibrary({
  products, openedProduct, onSelect, onActivate, onQuickStart, onListChange, interactive = true,
  compact = false, mobileSearchTarget, detail, onBrowse, homeHref, installProgress,
}: BookLibraryProps) {
  const { t } = useLocale(),
    [search] = useSearchParams();
  const showDetail = !compact && detail != null;
  const detailId = showDetail ? openedProduct : undefined;
  const previousDetail = useRef(detailId);
  const content = useRef<HTMLDivElement>(null);
  const [leavingShelf, setLeavingShelf] = useState(false);
  const [category, setCategory] = useState<BookCategory>('all');
  const headingMotion = useContentMotion<HTMLHeadingElement>(compact ? category : null);
  // Navigation opens the current game's category and preserves disclosure preferences.
  const [disclosures, setDisclosure] = useBookDisclosures('library-disclosures', defaultDisclosures, interactive);
  const [sidebarOrigin, setSidebarOrigin] = useState<BookCategory | null>(null);
  const [highlighted, setHighlighted] = useState<string>();
  const [query, setQuery] = useState(''),
    [sort, setSort] = useState('number');
  const [view, setView] = useState<'covers' | 'list'>('covers');
  const [resultsMinHeight, setResultsMinHeight] = useState(0);
  const [favorites, setFavorites] = useState<string[]>([]),
    [recent, setRecent] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null),
    results = useRef<HTMLDivElement>(null),
    selectedCard = useOptionsTarget('selectedCard');
  const {run: animateLibraryChange, cancel: cancelLibraryMotion} = useLibraryMotion(results);
  const coverOrigin = useRef<{id: string; link: HTMLElement; box: DOMRect; tilt?: string} | null>(null);
  const lastOpen = useRef(openedProduct);
  const coverDetail = useRef<{art: HTMLElement; box: DOMRect; bounds: DOMRect} | null>(null);
  useLayoutEffect(() => () => {
    // A departure to the lobby ends this visit even if the shelf is retained.
    lastOpen.current = undefined;
    coverOrigin.current = coverDetail.current = null;
  }, []);
  useLayoutEffect(() => {
    const previous = lastOpen.current;
    lastOpen.current = openedProduct;
    const origin = coverOrigin.current;
    const shelf = content.current?.querySelector<HTMLElement>('.book-content-main');
    if (openedProduct) {
      const target = document.querySelector<HTMLElement>(compact ? '.mobile-game-pages .game-detail-cover' : '.book-game-detail .game-detail-cover');
      const hero = target?.closest<HTMLElement>('.game-detail-hero');
      if (!target || !hero) return;
      const box = target.getBoundingClientRect();
      coverDetail.current = {art:target, box, bounds:hero.getBoundingClientRect()};
      if (previous) {setLeavingShelf(false); return;}
      const from = origin?.id === openedProduct ? origin.box : null;
      const arrival = from ? animateBookCover(target, from, box, 'open', origin?.tilt)
        : moveBook(target, {opacity:['0','1'], translate:['-22px 0','0 0'], scale:['.95','1']}, 310);
      const background = revealBookBackground(hero);
      const parts = hero.querySelectorAll<HTMLElement>('.game-detail-copy,.game-detail-tools,.game-detail-toolbar');
      const motions = Array.from(parts, part => moveBook(part, {opacity:['0','1'], translate:['0 9px','0 0']}, 325));
      const fade = from && shelf && moveBook(shelf, {opacity:['1','0']}, 215);
      let active = true;
      if (fade) void fade.finished.then(() => {if (active) setLeavingShelf(false);});
      else setLeavingShelf(false);
      return () => {active = false; background?.cancel(); arrival?.cancel(); fade?.cancel(); for (const motion of motions) motion?.cancel();};
    }
    if (!previous || !shelf) return;
    coverOrigin.current = null;
    setLeavingShelf(false);
    const link = origin?.id === previous && origin.link.isConnected ? origin.link
      : results.current?.querySelector<HTMLElement>(`[data-book-product="${previous}"]`);
    const target = link?.querySelector<HTMLElement>('.book-art');
    const fade = moveBook(shelf, {opacity:['.18','1']}, 267);
    const departing = coverDetail.current;
    coverDetail.current = null;
    // Measure the destination after the router restores the shelf in this commit.
    let back: (() => void) | undefined;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled && departing) back = returnBookCover(departing, target);
    });
    return () => {cancelled = true; fade?.cancel(); back?.();};
  }, [openedProduct, compact]);
  useLayoutEffect(() => {
    const previous = previousDetail.current;
    previousDetail.current = detailId;
    if (compact || previous === detailId) return;
    if (detailId) cancelLibraryMotion();
    else if (document.activeElement === document.body || document.activeElement?.matches('[data-book-category]')) {
      const target = results.current?.querySelector<HTMLElement>(`[data-book-product="${previous}"]`);
      if (target || document.activeElement === document.body) (target ?? input.current)?.focus({ preventScroll: true });
    }
  }, [detailId, compact, cancelLibraryMotion]);
  function reserveResultsSpace() {
    if (!results.current) return;
    // Keep the exposed canvas in the same viewport when filtering shortens it.
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const canvas = results.current.getBoundingClientRect();
    setResultsMinHeight(Math.max(0, Math.min(canvas.height, Math.ceil(viewportHeight - canvas.top))));
  }
  const labels: Record<BookCategory, string> = {
    all: t('library.category.all'),
    favorites: t('library.category.favorites'),
    pc98: t('library.category.pc98'),
    windows: t('library.category.windows'),
    'spin-off': t('library.category.spinOff'),
    doujin: t('library.category.doujin'),
  };
  const sortOptions = [
    { value: 'number', label: t('library.sort.number') },
    { value: 'reverse', label: t('library.sort.reverse') },
    { value: 'name', label: t('library.sort.name') },
  ];
  const available = useMemo(() => products.filter(product => !product.multiplayer && !product.hidden), [products]);
  const detailProduct = showDetail ? available.find((product) => product.id === openedProduct) : undefined;
  const detailCategory = detailProduct ? sidebarOrigin ?? bookWorkCategories(detailProduct)[0] : undefined;
  useLayoutEffect(() => {
    if (!detailCategory || !openedProduct) return;
    setDisclosure(detailCategory, true);
  }, [detailCategory, openedProduct, setDisclosure]);
  useEffect(() => {
    if (!interactive) return;
    const refresh = () => {
      setFavorites(readBookPreference('favorites', [], stringArray));
      setRecent(readBookPreference('recent', [], stringArray));
      setView(
        readBookPreference(
          'view',
          'covers',
          (value): value is 'covers' | 'list' => value === 'covers' || value === 'list',
        ),
      );
    };
    refresh();
    window.addEventListener(BOOK_PREFERENCES_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(BOOK_PREFERENCES_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [interactive]);
  const list = useMemo(() => filterBookProducts(available, category, favorites, query, sort), [available, category, favorites, query, sort]);
  const columns = useMemo(() => view === 'list' ? categories.flatMap(({id, Icon}) => {
    // All and Favorites are filters. A title appears once, in its primary series.
    if (id === 'all' || id === 'favorites') return [];
    const entries = list.filter(product => bookWorkCategories(product)[0] === id);
    return entries.length ? [{id, Icon, entries}] : [];
  }) : [], [list, view]);
  useEffect(() => {
    onListChange?.(view === 'list' ? columns.flatMap(column => column.entries) : list);
  }, [list, columns, view, onListChange]);
  const categoryProducts = useMemo(() => new Map(categories.map(({id}) =>
    [id, filterBookProducts(available, id, favorites, '', sort)] as const)), [available, favorites, sort]);
  const selectedSidebar = sidebarOrigin && disclosures[sidebarOrigin] &&
    categoryProducts.get(sidebarOrigin)?.some(product => product.id === openedProduct) ? sidebarOrigin : null;
  const changeCategory = (value: string) => {
    if (!value) return;
    reserveResultsSpace();
    const next = value as BookCategory;
    const nextIds = new Set(filterBookProducts(available, next, favorites, query, sort).map(product => product.id));
    animateLibraryChange(() => setCategory(next), {nextIds: view === 'covers' ? nextIds : undefined});
    if (showDetail) onBrowse?.();
  };
  const toggleFavorite = (id: string) => {
    reserveResultsSpace();
    const next = favorites.includes(id) ? favorites.filter((item) => item !== id) : [...favorites, id];
    setFavorites(next);
    writeBookPreference('favorites', next);
  };
  const activate = (event: MouseEvent<HTMLElement>, product: LibraryProduct, origin: BookCategory | null = null) => {
    // Releasing a long press can dispatch a click on the link underneath the menu.
    if (event.currentTarget.closest('.book-card[data-popup-open]')) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const art = event.currentTarget.querySelector('.book-art');
    coverOrigin.current = art ? {
      id: product.id, link: event.currentTarget,
      // A flat cover can still be following the pointer when clicked.
      box: (art.querySelector('.jewel-cover') ?? art).getBoundingClientRect(),
      tilt: art.querySelector<HTMLElement>('.jewel-shadow')?.style.transform,
    } : null;
    // Opening a route resets document scroll. Keep the disappearing shelf
    // aligned with the clicked artwork until its fade has finished.
    if (art) content.current?.style.setProperty('--shelf-offset', -window.scrollY + 'px');
    if (art && !compact) setLeavingShelf(true);
    setSidebarOrigin(origin);
    onSelect(product.id);
    onActivate(product.id);
  };
  const gameLink = (product: LibraryProduct, recentLink = false, priority = false) => (
    <a
      ref={
        openedProduct === product.id && !selectedSidebar && (!recentLink || !list.some((item) => item.id === product.id))
          ? selectedCard
          : undefined
      }
      className={recentLink ? 'book-recent-link' : view === 'list' ? 'book-rail-game' : 'book-game-link'}
      href={product.href}
      data-book-product={product.id}
      data-game={product.gameId}
      aria-label={recentLink ? product.title : undefined}
      title={`${product.title} | ${product.subtitle}`}
      aria-current={openedProduct === product.id ? 'page' : undefined}
      onClick={interactive ? event => activate(event, product) : undefined}
    >
      {!recentLink && view === 'list' ? <BookRailGameIdentity product={product}/> : <>
        <span className="book-art">
          <BookCover key={bookArtwork(product)} product={product} priority={priority} thumbnail={recentLink} />
        </span>
        <span className="book-identity">
          <span className="book-title-line">
            <strong title={product.title}>{product.title}</strong>
            {recentLink && <BookWorkNumber gameId={product.gameId} number={product.number} />}
          </span>
          <span className="visually-hidden">{product.subtitle}</span>
        </span>
      </>}
    </a>
  );
  const gameCard = (product: LibraryProduct, index: number) => (
    <ContextMenu.Root key={product.id}>
      <ContextMenu.Trigger render={<article/>} className="book-card" data-book-card={product.id}
        data-highlighted={highlighted === product.id || undefined}
        onFocus={event => {if (event.target.matches(':focus-visible')) setHighlighted(product.id);}}
        onBlur={() => setHighlighted(undefined)}>
        {gameLink(product, false, !showRecent && index === 0)}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="ui-positioner" collisionPadding={12}>
          <ContextMenu.Popup className="ui-menu ui-dropdown-motion book-work-actions" aria-label={product.title}>
            {onQuickStart && <ActionMenuItem data-book-quick-start={product.id} disabled={!interactive} onAction={() => onQuickStart(product.id)}>
              <Play aria-hidden="true"/>{t('action.start')}
            </ActionMenuItem>}
            <ActionMenuItem data-book-favorite={product.id} disabled={!interactive} onAction={() => toggleFavorite(product.id)}>
              <Star aria-hidden="true" fill={favorites.includes(product.id) ? 'currentColor' : 'none'}/>
              {t(favorites.includes(product.id) ? 'library.unfavorite' : 'library.favorite', {title: product.title})}
            </ActionMenuItem>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
  const displayedRecent =
    search.get('preview') === 'recent' ? available.slice(0, 7).map((product) => product.id) : recent;
  const history = displayedRecent
    .map((id) => available.find((product) => product.id === id))
    .filter((product): product is LibraryProduct => !!product)
    .slice(0, 20);
  const showRecent = history.length > 0 && !query.trim();
  const changeView = (value: string) => {
    if (value !== 'covers' && value !== 'list') return;
    reserveResultsSpace();
    animateLibraryChange(() => {setView(value); writeBookPreference('view', value);});
  };
  const nextView = view === 'covers' ? 'list' : 'covers';
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const categoryMenu = useRef<HTMLDivElement>(null);
  const categoryChoices: BookGameGroupsProps<BookCategory> = {
    interactive,
    groups:categories.map(({id, Icon}) => {
      const entries = categoryProducts.get(id) ?? [];
      const expandable = !compact && id !== 'all' && entries.length > 0;
      return {id, icon:Icon, label:labels[id], count:entries.length, selected:id === category, panelId:`bookCategory-${id}`,
        products:expandable && Object.hasOwn(disclosures, id) ? entries : undefined,
        expanded:disclosures[id] === true,
        onExpand:expandable ? (open:boolean) => setDisclosure(id, open, true) : undefined,
        onSelect:() => {
          if (compact) setCategoriesOpen(false);
          if (expandable) setDisclosure(id, true);
          if (id !== category) changeCategory(id);
          else {
            cancelLibraryMotion();
            if (showDetail) onBrowse?.();
          }
        }};
    }),
    gameAction:(product,id) => ({href:product.href, selected:openedProduct === product.id,
      highlighted:!showDetail && highlighted === product.id,
      anchorRef:selectedSidebar === id && openedProduct === product.id ? selectedCard : undefined,
      onClick:event => activate(event, product, id)}),
  };
  const downloadLink = <Button variant="ghost" size="icon" className="book-sidebar-footer-link" title={t('downloadTasks.pageTitle')}
    render={<AppLink href={launcherSectionHref(homeHref, 'installs')} rememberEntry/>}>
    <Download aria-hidden="true"/>
    <span className="visually-hidden">{t('downloadTasks.pageTitle')}</span>
    {installProgress}
  </Button>;
  return (
    <div className={`book-library book-view-${view}`} data-ui-kit="home">
      {compact ? createPortal(downloadLink, document.body) : <BookGameRail
        label={t('library.categories')} footer={downloadLink}
        search={{query, inputRef:input, id:'librarySearch', shortcut:true, controls:showDetail ? undefined : 'bookGameGrid',
          onChange:next => {
            reserveResultsSpace();
            setQuery(next);
            if (showDetail) onBrowse?.();
          }}}
        {...categoryChoices}/>}
      <div ref={content} className="book-content" data-work-detail={showDetail || undefined}>
        {showDetail && detail}
        <Activity mode={showDetail && !leavingShelf ? 'hidden' : 'visible'}><div className="book-content-main" data-covered={showDetail || (compact && !!openedProduct) || undefined} inert={showDetail}>
          {compact && mobileSearchTarget && createPortal(<LibrarySearch query={query} interactive={interactive} onFocus={openedProduct ? onBrowse : undefined} onChange={value => {
            reserveResultsSpace();
            setQuery(value);
          }}/>, mobileSearchTarget)}
          {showRecent && (
            <section className="book-recent" aria-labelledby="bookRecentTitle">
              <h2 className="book-section-heading" id="bookRecentTitle">{t('library.recent')}</h2>
              <div className="book-recent-games">
                {history.map((product, index) => (
                  <article key={product.id}>{gameLink(product, true, index === 0)}</article>
                ))}
              </div>
            </section>
          )}
          <div className="book-view-header">
            <div className="book-current">
              <h2 className="book-section-heading" ref={headingMotion}>
                {compact ? (
                  <Popover open={categoriesOpen} onOpenChange={setCategoriesOpen}>
                    <PopoverTrigger render={<Button variant="ghost" className="book-category-menu" disabled={!interactive}>
                      {labels[category]}<ChevronDown aria-hidden="true"/>
                    </Button>}/>
                    <PopoverContent ref={categoryMenu} className="book-categories ui-dropdown-motion" aria-label={t('library.categories')}
                      initialFocus={() => categoryMenu.current?.querySelector<HTMLElement>('[aria-pressed="true"]')}
                      onKeyDown={navigateBookGroups}>
                      <div className="book-menu-heading">
                        <span>{t('library.categories')}</span>
                        <PopoverClose aria-label={t('action.close')}><X aria-hidden="true"/></PopoverClose>
                      </div>
                      <BookGameGroups {...categoryChoices}/>
                    </PopoverContent>
                  </Popover>
                ) : labels[category]}
              </h2>
              <span role="status" aria-live="polite">
                {t('library.count', { count: list.length })}
              </span>
            </div>
            <Toolbar className="book-tools">
              {!compact && (
                <ChoiceGroup type="single" className="book-view-switch" value={view}
                  onValueChange={changeView} disabled={!interactive} aria-label={t('library.view')}>
                  {(['covers', 'list'] as const).map(mode => (
                    <ChoiceItem key={mode} value={mode} data-book-view={mode}
                      onClick={() => {if (view === mode) cancelLibraryMotion();}}>
                      {mode === 'covers' ? <Grid2X2 aria-hidden="true"/> : <List aria-hidden="true"/>}
                      <span>{t(mode === 'covers' ? 'library.covers' : 'library.list')}</span>
                    </ChoiceItem>
                  ))}
                </ChoiceGroup>
              )}
              <Select
                value={sort}
                items={sortOptions}
                onValueChange={(value) => {
                  animateLibraryChange(() => setSort(value), {reorder: true});
                }}
                disabled={!interactive}
              >
                <SelectTrigger className="book-sort" aria-label={t('library.sort')}>
                  {compact ? <ArrowUpDown aria-hidden="true"/> : <SelectValue/>}
                </SelectTrigger>
                <SelectContent align="end" className="book-sort-menu">
                  {sortOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {compact && (
                <Button variant="ghost" size="icon" className="book-flip-view" data-book-view={nextView}
                  aria-label={t(nextView === 'covers' ? 'library.covers' : 'library.list')}
                  disabled={!interactive} onClick={() => changeView(nextView)}>
                  {nextView === 'covers' ? <Grid2X2 aria-hidden="true"/> : <List aria-hidden="true"/>}
                </Button>
              )}
            </Toolbar>
          </div>
          <div
            ref={results}
            className={view === 'list' ? 'book-grid book-category-games' : 'book-grid'}
            id="bookGameGrid"
            data-empty={!list.length || undefined}
            style={resultsMinHeight ? { minHeight: resultsMinHeight } : undefined}
          >
            {view === 'list' ? columns.map(({id, Icon, entries}) => (
              <section className="book-list-column" key={id} data-book-series={id} aria-label={labels[id]}>
                {category !== id && <h3><Icon aria-hidden="true"/>{labels[id]}</h3>}
                {entries.map(gameCard)}
              </section>
            )) : list.map(gameCard)}
            {!list.length && (
              <div className="book-empty">
                <Search aria-hidden="true" />
                <h3>{t(category === 'favorites' && !query ? 'library.emptyFavorites' : 'library.emptySearch')}</h3>
                <Button
                  variant="outline"
                  className="max-[780px]:h-11"
                  disabled={!interactive}
                  onClick={() => {
                    reserveResultsSpace();
                    setQuery('');
                    setCategory('all');
                  }}
                >
                  {t('library.viewAll')}
                </Button>
              </div>
            )}
          </div>
        </div></Activity>
      </div>
    </div>
  );
}

function BookCover({product, priority, thumbnail}: {product: LibraryProduct; priority: boolean; thumbnail: boolean}) {
  const image = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const source = bookArtwork(product);
  useEffect(() => {
    // A cached thumbnail may finish before hydration attaches its load listener.
    if (thumbnail && source && image.current?.complete) setStatus(image.current.naturalWidth ? 'ready' : 'error');
  }, [source, thumbnail]);
  if (!source || status === 'error') return (
    <span className="book-cover-fallback">
      th{product.number}
      <strong>{product.title}</strong>
    </span>
  );
  const artwork = {
    src: source,
    loading: priority ? 'eager' : 'lazy',
    fetchPriority: priority ? 'high' : undefined,
    onLoad: () => setStatus('ready'),
    onError: () => setStatus('error'),
  } as const;
  return <>
    {status === 'loading' && <Skeleton className="absolute inset-0 rounded-none"/>}
    {thumbnail ? <img ref={image} alt="" {...artwork} decoding="async"/> : <JewelCover alt="" {...artwork}/>}
  </>;
}
