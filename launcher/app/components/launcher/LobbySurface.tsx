import {BookButton} from './BookButton';
import {useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref} from 'react';
import {createPortal} from 'react-dom';
import {Activity, ChevronDown, Trophy} from 'lucide-react';
import {LibrarySearch} from './LibrarySearch';
import type {DirectoryView} from '../directory/DirectoryRoomBlocks';
import type {RoomCounts} from '../directory/directory-room-filter';
import { useLocale } from '../../i18n';
import type { LibraryCardsProps } from './LibraryCards';
import {BookDirectoryGames} from './BookDirectoryGames';
import {accountsEnabled} from '../../release-features';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {LoadingActivity} from '../../ui/loading-activity';
import {useCompactNavigation} from '../../navigation/navigation-motion';

export interface LobbySurfaceProps extends Omit<
  LibraryCardsProps,
  'variant' | 'lobbyLink' | 'inert'
> {
  masthead: ReactNode;
  rankingsHref: string;
  onNetwork: (() => void) | null;
  networkRunning?: boolean;
  connectionWarning?: ReactNode;
  membership?: ReactNode;
  notice?: string;
  roomTools: ReactNode;
  assetUrl?(path: string): string;
  roomFilters?: ReactNode;
  roomList: ReactNode;
  roomListRef?: Ref<HTMLUListElement>;
  beforeGameChange?: ComponentProps<typeof BookDirectoryGames>['beforeGameChange'];
  hasRooms: boolean;
  loading: boolean;
  emptyState: {
    title: string;
    hint?: string;
    action?: { label: string; onClick: () => void };
  } | null;
  roomCount: string;
  roomCounts?: RoomCounts;
  roomView?: DirectoryView;
  roomSearch?: Pick<ComponentProps<typeof LibrarySearch>, 'query' | 'onChange'>;
  mobileSearchTarget?: HTMLElement | null;
  bookmarks?: ReactNode;
  favoriteProducts?: readonly string[];
  onFavoriteProductsChange?(products: string[]): void;
  children?: ReactNode;
  productFilters?: readonly string[];
  viewingProduct?: string;
  onProductFiltersChange?(products: string[]): void;
}
/** Dedicated lobby skeleton from main lobby.html43–105, without home brand/footer. */
export function LobbySurface({
  masthead,
  rankingsHref,
  onNetwork,
  networkRunning = false,
  connectionWarning,
  membership,
  notice,
  roomTools,
  roomView,
  roomSearch,
  mobileSearchTarget,
  bookmarks,
  roomFilters,
  roomList,
  roomListRef,
  hasRooms,
  loading,
  emptyState,
  roomCount,
  assetUrl = path => path,
  children,
  ...rail
}: LobbySurfaceProps) {
  const {t, locale} = useLocale();
  const compact = useCompactNavigation();
  const showLoading = loading && !hasRooms && rail.interactive !== false;
  const [expanded, setExpanded] = useState(false);
  const toolbar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = toolbar.current;
    if (!bar || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => {
      bar.parentElement?.style.setProperty('--lobby-toolbar-height', bar.offsetHeight + 'px');
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const search = roomSearch && {...roomSearch, label:t('directory.search'), controls:'roomList', shortcut:true};
  const mobileSearch = compact && search && <LibrarySearch {...search} interactive={rail.interactive}/>;
  const supportLinks = <nav className="lobby-support-links" aria-label={t('lobby.title')}>
    <BookButton variant="unstyled" className={`lobby-support-link${networkRunning ? ' running' : ''}`}
      id="lobbyNetworkCheck" aria-disabled={networkRunning ? 'true' : undefined} title={t('networkCheck.action')}
      disabled={!onNetwork} onClick={onNetwork ?? undefined}>
      <Activity aria-hidden="true"/><span>{t('networkCheck.action')}</span>
    </BookButton>
    {accountsEnabled && <BookButton variant="unstyled" className="lobby-support-link" title={t('th09.ratingBoard')}
      render={<a href={withUiLanguage(rankingsHref, locale)}/>}>
      <Trophy aria-hidden="true"/><span>{t('th09.ratingBoard')}</span>
    </BookButton>}
  </nav>;
  return (
    <>
      <main className="lobby-main book-directory" inert={rail.interactive === false}>
        {masthead}
        <div className="lobby-directory-body">
        {!compact && <BookDirectoryGames {...rail} search={search}/>}
        <div className="lobby-rooms-column">
        <div className="lobby-toolbar" ref={toolbar}>
          <header className="lobby-intro" data-expanded={expanded}>
            <h1>{t('lobby.title')}</h1>
            <BookButton className="lobby-extras-toggle" variant="unstyled" aria-label={t('nav.more')}
              aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><ChevronDown aria-hidden="true"/></BookButton>
            <span className="lobby-title-count" id="roomCount" aria-live="polite" hidden={!hasRooms}>{roomCount}</span>
            {mobileSearchTarget ? createPortal(mobileSearch, mobileSearchTarget) : mobileSearch}
            {supportLinks}
            <div className="lobby-actions">{roomTools}</div>
          </header>
          <p className="lobby-notice" id="notice" role="status" hidden={!notice}>{notice}</p>
          {membership}
          <div className="lobby-room-tools">
            {roomFilters}
          </div>
        </div>
        {bookmarks}
        <section
          className="lobby-list-surface"
          aria-label={t('lobby.rooms')}
          data-has-rooms={hasRooms}
        >
          {connectionWarning}
          <ul ref={roomListRef} className="lobby-room-list" data-view={roomView} id="roomList" aria-busy={loading} hidden={!hasRooms}>
            {roomList}
          </ul>
          <div className={showLoading ? 'lobby-empty' : 'visually-hidden'} id="listLoading" role="status" hidden={!loading}>
            {showLoading ? <LoadingActivity assetUrl={assetUrl} status={t('lobby.loadingHint')} context="multiplayer"/> : t('lobby.loadingHint')}
          </div>
          {emptyState && (
            <div className="lobby-empty" id="emptyState">
              <h2 id="emptyTitle">{emptyState.title}</h2>
              {emptyState.hint && <p id="emptyHint">{emptyState.hint}</p>}
              {emptyState.action && (
                <BookButton variant="action"
                  className="lobby-button"
                  id="emptyAction"
                  type="button"
                  onClick={emptyState.action.onClick}
                >
                  {emptyState.action.label}
                </BookButton>
              )}
            </div>
          )}
        </section>
        </div>
        </div>
      </main>
      {children}
    </>
  );
}
