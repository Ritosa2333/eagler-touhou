import {BookButton} from '../launcher/BookButton';
import {Activity} from 'lucide-react';
import {Button} from '../../ui/button';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {writeBookPreference} from '../launcher/book-preferences';
import {orderedDirectoryGames, useDirectoryFavorites} from '../launcher/BookDirectoryGames';
import {createLibraryProducts, groupMultiplayerWorks} from '../launcher/products';
import {useWorkspaceLayout} from '../player/workspace-layout';
import {useCompactNavigation} from '../../navigation/navigation-motion';
import {useListLayoutMotion} from '../../ui/use-list-layout-motion';
import {useLocale} from '../../i18n';
import {microLayoutTiming} from '../../ui/micro-motion';
import {LobbySurface, type LobbySurfaceProps} from '../launcher/LobbySurface';
import {DirectoryRoomBlocks, type DirectoryView} from './DirectoryRoomBlocks';
import {directoryRoomKey as roomKey} from './directory-room-rules';
import {DirectoryBookmarks} from './DirectoryBookmarks';
import {LobbyRoomTools} from './LobbyRoomTools';
import {defaultDirectoryRoomFilters, filterDirectoryRooms, hasDirectoryRoomFilters, orderCompetitiveOpenRooms, searchDirectoryRooms} from './directory-room-filter';
import {DirectoryRoomFilters} from './DirectoryRoomFilters';
import {ratedGames,ratingGameForProduct} from '../../models/competitive-games';
import {useRatingsByGame} from '../../services/ratings';
import type {DirectoryFormMode, DirectoryRoom, LobbyDirectoryService} from '../../services/lobby-directory';

type Derived = 'roomView' | 'roomSearch' | 'bookmarks' | 'roomFilters' | 'selectedProduct' | 'connectionWarning' | 'membership' | 'notice' | 'roomTools' | 'roomList' | 'roomListRef' | 'beforeGameChange' | 'hasRooms' | 'loading' | 'emptyState' | 'roomCount' | 'roomCounts';
const roomMotionRetention = microLayoutTiming.duration + 40;
export interface LobbyDirectoryViewProps extends Omit<LobbySurfaceProps, Derived> {
  service: LobbyDirectoryService;
  assetUrl(path: string): string;
  /** The owner prepares the model then opens the original same-URL form entry. */
  onOpenForm(mode: DirectoryFormMode): void;
  initialRows?: boolean;
  onReplay?(): void;
}
/** Original lobby.mts349–385 render conditions, composed once in LobbySurface. */
export function LobbyDirectoryView({service, assetUrl, onOpenForm, onReplay, initialRows = false, ...surface}: LobbyDirectoryViewProps) {
  const {t} = useLocale(), snapshot = useSyncExternalStore(service.subscribe, service.getSnapshot, service.getSnapshot);
  const [roomFilter, setRoomFilter] = useState(defaultDirectoryRoomFilters);
  const liveRoomKeys = useMemo(() => new Set(snapshot.rooms.map(roomKey)), [snapshot.rooms]);
  const seenRooms = useRef<Set<string> | null>(null);
  const arrivalTimers = useRef(new Set<number>());
  const [arrivals, setArrivals] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => () => {arrivalTimers.current.forEach(timer => {window.clearTimeout(timer);}); arrivalTimers.current.clear();}, []);
  useEffect(() => {
    if (snapshot.connection !== 'live' || snapshot.loading) return;
    const previous = seenRooms.current;
    seenRooms.current = liveRoomKeys;
    if (!previous) return;
    const added = [...liveRoomKeys].filter(key => !previous.has(key));
    if (!added.length) return;
    setArrivals(current => new Set([...current, ...added]));
    const timer = window.setTimeout(() => {
      arrivalTimers.current.delete(timer);
      setArrivals(current => {const next = new Set(current); added.forEach(key => {next.delete(key);}); return next;});
    }, roomMotionRetention);
    arrivalTimers.current.add(timer);
  }, [liveRoomKeys, snapshot.connection, snapshot.loading]);
  const favorites = useDirectoryFavorites();
  const compactNavigation = useCompactNavigation();
  const {compact: compactRoom} = useWorkspaceLayout('room');
  const allowList = !compactNavigation && !compactRoom;
  const [chosenView, setView] = useState<DirectoryView>('list');
  const view = !allowList && chosenView === 'list' ? 'mixed' : chosenView;
  const [bookmark, setBookmark] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [localFilters, setLocalFilters] = useState<string[]>();
  const {loading, selectedProduct, rooms, visibleRooms: serverVisibleRooms} = snapshot;
  const productFilters = surface.productFilters ?? localFilters;
  const viewingProduct = surface.viewingProduct ?? (productFilters === undefined ? selectedProduct : '');
  const selected = productFilters?.length ? productFilters : viewingProduct ? [viewingProduct] : [];
  const roomMotion = useListLayoutMotion<HTMLUListElement>('.lobby-room-row',
    JSON.stringify([[...favorites].sort(), roomFilter, selected, view, query]));
  function changeRoomFilter(next: typeof roomFilter) {
    roomMotion.capture(true);
    setRoomFilter(next);
  }
  function changeProducts(ids: string[]) {
    if (surface.onProductFiltersChange) surface.onProductFiltersChange(ids);
    else {
      setLocalFilters(ids);
      surface.onSelect(ids.length === 1 ? ids[0] : '');
    }
  }
  const products = surface.products.length ? surface.products
    : createLibraryProducts(snapshot.products, assetUrl, id => `?game=${id}`);
  const ordered = groupMultiplayerWorks(orderedDirectoryGames(products, favorites)).flatMap(group => group.products);
  const roomCounts = snapshot.connection === 'live' ? snapshot.roomCounts : undefined;
  const searched = useMemo(() => searchDirectoryRooms(rooms, query, t), [rooms, query, t]);
  // During refresh keep last-known rows in place, subject to the current selections.
  const filteredRooms = useMemo(() => {
    if (productFilters?.length) return searched.filter(room => productFilters.includes(room.product));
    if (viewingProduct) return searched.filter(room => room.product === viewingProduct);
    if (loading || productFilters !== undefined) return searched;
    return searchDirectoryRooms(serverVisibleRooms, query, t);
  }, [loading, searched, serverVisibleRooms, productFilters, viewingProduct, query, t]);
  const filtered = useMemo(() => filterDirectoryRooms(filteredRooms, roomFilter).sort((a, b) =>
    Number(favorites.includes(b.product)) - Number(favorites.includes(a.product))), [filteredRooms, roomFilter, favorites]);
  const rosters=Object.fromEntries(ratedGames.map(game=>[game,filtered.filter(room=>ratingGameForProduct(room.product)===game).flatMap(room=>room.seats.map(seat=>seat?.profile?.username))]));
  const activeGames=ratedGames.filter(game=>filtered.some(room=>ratingGameForProduct(room.product)===game));
  const ratingsByGame=useRatingsByGame(activeGames,surface.interactive!==false,rosters);
  const sortedRooms=useMemo(()=>orderCompetitiveOpenRooms(filtered,ratingsByGame),[filtered,ratingsByGame]);
  const state = {...snapshot, loading: loading && !snapshot.connectionInterrupted, visibleRooms: sortedRooms};
  // Keep closing rooms in their original slots until the fade finishes. A room
  // hidden by a filter is still live, so it leaves the layout immediately.
  const [retained, setRetained] = useState<readonly DirectoryRoom[]>([]);
  const exitTimers = useRef(new Map<string, number>());
  const exitingKeys = new Set<string>();
  const visibleRooms = sortedRooms.slice();
  if (snapshot.connection === 'live' && !loading) {
    retained.forEach((room, index) => {
      const id = roomKey(room);
      if (liveRoomKeys.has(id)) return;
      exitingKeys.add(id);
      visibleRooms.splice(index, 0, room);
    });
  }
  useEffect(() => () => {exitTimers.current.forEach(timer => {window.clearTimeout(timer);}); exitTimers.current.clear();}, []);
  useLayoutEffect(() => {
    if (snapshot.connection !== 'live' || loading) return;
    if (visibleRooms.length !== retained.length || visibleRooms.some((room, i) => room !== retained[i])) {
      setRetained(visibleRooms);
    }
    for (const [id, timer] of exitTimers.current) {
      if (exitingKeys.has(id)) continue;
      window.clearTimeout(timer);
      exitTimers.current.delete(id);
    }
    for (const id of exitingKeys) {
      if (exitTimers.current.has(id)) continue;
      exitTimers.current.set(id, window.setTimeout(() => {
        exitTimers.current.delete(id);
        setRetained(current => current.filter(room => roomKey(room) !== id));
      }, roomMotionRetention));
    }
  }, [snapshot.connection, loading, visibleRooms, retained, exitingKeys]);
  // A product selection narrows the room list, not the other choices in the picker.
  const bookmarkProducts = useMemo(() => {
    const candidates = view === 'grouped' ? sortedRooms
      : filterDirectoryRooms(snapshot.bookmarkRooms === rooms ? searched
        : searchDirectoryRooms(snapshot.bookmarkRooms, query, t), roomFilter);
    return new Set<string>(candidates.map(room => room.product));
  }, [view, sortedRooms, snapshot.bookmarkRooms, rooms, searched, query, t, roomFilter]);
  const rows = {...state, visibleRooms};
  const disabled = state.connection !== 'live' || !!state.mine || state.leaving || !state.products.length;
  const warning = <aside className="lobby-warning lobby-connection-warning" id="connectionWarning" role="alert" hidden={!state.connectionInterrupted}>
    <div><svg className="lobby-connection-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 4.7 2.8 18a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg><strong id="connectionWarningTitle">{t(state.connection === 'unsupported' ? 'lobby.unsupported' : state.rooms.length ? 'lobby.disconnected' : 'lobby.offline')}</strong><p id="connectionWarningHint">{t(state.connection === 'unsupported' ? 'lobby.unsupportedHint' : state.connection === 'missing' ? 'lobby.noService' : 'lobby.refreshHint')}{state.connectionDetail && ` | ${state.connectionDetail}`}</p></div>
    <div className="lobby-connection-actions">
      <BookButton variant="action" className="lobby-button" id="connectionRefresh" type="button" onClick={service.retry}>{t('lobby.refresh')}</BookButton>
      {state.connectionInterrupted && surface.onNetwork && <Button variant="ghost" size="lg" className="lobby-warning-network"
        disabled={surface.networkRunning} onClick={surface.onNetwork}><Activity aria-hidden="true"/>{t('networkCheck.action')}</Button>}
    </div>
  </aside>;
  const membership = <aside className="lobby-membership" id="membership" hidden={!state.mine}><strong id="membershipTitle">{state.mine ? t('lobby.mine', {code: state.mine.code}) : ''}</strong><p id="membershipHint">{t(state.supportsRecovery ? 'lobby.mineHint' : 'lobby.releaseUnsupported')}</p><BookButton variant="action" className="lobby-button" id="releaseMembership" type="button" hidden={!state.mine || !state.supportsRecovery} disabled={!!state.recovering || state.connection !== 'live' || state.leaving || !state.mine?.recoveryToken} onClick={service.releaseMembership}>{t(state.recovering ? 'lobby.releasing' : 'lobby.release')}</BookButton></aside>;
  const roomTools = <LobbyRoomTools disabled={disabled} loading={state.loading} onCreate={() => onOpenForm('create')} onJoin={() => onOpenForm('join')} onRefresh={service.refreshRooms} onReplay={onReplay}/>;
  const roomFilters = <DirectoryRoomFilters rooms={filteredRooms} value={roomFilter} onChange={changeRoomFilter}
    count={state.visibleRooms.length} view={view} allowList={allowList} onViewChange={next => {roomMotion.capture(true); setView(next);}}/>;
  const filtering = hasDirectoryRoomFilters(roomFilter) || !!productFilters?.length || !!surface.viewingProduct || !!query.trim();
  function reset() {
    changeRoomFilter(defaultDirectoryRoomFilters);
    setQuery('');
    if (selected.length) changeProducts([]);
  }
  function emptyState() {
    if (state.loading || state.visibleRooms.length || state.connectionInterrupted) return null;
    if (state.connection === 'live') {
      if (!filtering) return {title: t('lobby.empty')};
      return {
        title: t('directory.noMatches'),
        hint: t('directory.filterHint'),
        action: {label: t('directory.clearFilters'), onClick: reset},
      };
    }
    if (state.connection === 'loading') return {title: t('lobby.connecting'), hint: t('lobby.loadingHint')};
    const unsupported = state.connection === 'unsupported';
    return {
      title: t(unsupported ? 'lobby.unsupported' : 'lobby.offline'),
      hint: t(unsupported ? 'lobby.unsupportedHint' : state.connection === 'missing' ? 'lobby.noService' : 'lobby.offlineHint'),
      action: {label: t('lobby.retry'), onClick: () => service.retry()},
    };
  }
  return <LobbySurface {...surface} products={products} assetUrl={assetUrl} selectedProduct={viewingProduct}
    connectionWarning={warning} membership={membership} notice={state.notice} roomTools={roomTools} roomFilters={roomFilters}
    roomSearch={{query, onChange: next => {roomMotion.capture(true); setQuery(next);}}} roomView={view}
    beforeGameChange={reason => {if (reason === 'favorite') roomMotion.capture();}}
    productFilters={productFilters} viewingProduct={viewingProduct} onProductFiltersChange={changeProducts}
    favoriteProducts={favorites} onFavoriteProductsChange={next => writeBookPreference('multiplayer-favorites', next)}
    roomListRef={roomMotion.ref} roomCounts={roomCounts}
    bookmarks={<DirectoryBookmarks products={ordered.filter(product => bookmarkProducts.has(product.id))}
      view={view} selected={selected} onFilter={changeProducts}
      counts={roomCounts} listRef={roomMotion.ref} active={bookmark} onChange={setBookmark}/>}
    roomList={<DirectoryRoomBlocks products={ordered} view={view} selection={selected.join(',')} onBrowse={setBookmark}
      snapshot={rows} service={service} ratingsByGame={ratingsByGame} initialRows={initialRows} arrivals={arrivals} exiting={exitingKeys}/>}
    hasRooms={!!rows.visibleRooms.length} loading={state.loading} emptyState={emptyState()}
    roomCount={state.loading && !state.visibleRooms.length ? '' : t('lobby.roomCount', {count: state.visibleRooms.length})}/>;
}
