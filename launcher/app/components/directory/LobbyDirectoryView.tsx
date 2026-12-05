import {BookButton} from '../launcher/BookButton';
import {Activity} from 'lucide-react';
import {Button} from '../../ui/button';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {BOOK_PREFERENCES_EVENT, readBookPreference, stringArray} from '../launcher/book-preferences';
import {useListLayoutMotion} from '../../ui/use-list-layout-motion';
import {useLocale} from '../../i18n';
import {microLayoutTiming} from '../../ui/micro-motion';
import {LobbySurface, type LobbySurfaceProps} from '../launcher/LobbySurface';
import {DirectoryRoomRows} from './DirectoryRoomRows';
import {LobbyRoomTools} from './LobbyRoomTools';
import {defaultDirectoryRoomFilters, filterDirectoryRooms, hasDirectoryRoomFilters, orderCompetitiveOpenRooms} from './directory-room-filter';
import {DirectoryRoomFilters} from './DirectoryRoomFilters';
import {ratedGames,ratingGameForProduct} from '../../models/competitive-games';
import {useRatingsByGame} from '../../services/ratings';
import type {DirectoryFormMode, DirectoryRoom, LobbyDirectoryService} from '../../services/lobby-directory';

type Derived = 'roomFilters' | 'selectedProduct' | 'connectionWarning' | 'membership' | 'notice' | 'roomTools' | 'roomList' | 'roomListRef' | 'beforeGameChange' | 'hasRooms' | 'loading' | 'emptyState' | 'roomCount' | 'roomCounts' | 'roomUsersArtwork';
const roomKey = (room: DirectoryRoom) => `${room.product}-${room.code}`;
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
  const [favorites, setFavorites] = useState<string[]>([]);
  const roomMotion = useListLayoutMotion<HTMLUListElement>(':scope > .lobby-room-row',
    JSON.stringify([[...favorites].sort(), roomFilter, surface.productFilters, surface.viewingProduct]));
  function changeRoomFilter(next: typeof roomFilter) {
    roomMotion.capture(true);
    setRoomFilter(next);
  }
  useEffect(() => {
    const refresh = () => setFavorites(readBookPreference('multiplayer-favorites', [], stringArray));
    refresh(); window.addEventListener(BOOK_PREFERENCES_EVENT, refresh); window.addEventListener('storage', refresh);
    return () => {window.removeEventListener(BOOK_PREFERENCES_EVENT, refresh); window.removeEventListener('storage', refresh);};
  }, []);
  // Keep matching last-known rows while refreshing; the loading layer does not move them.
  const {loading, selectedProduct, rooms, visibleRooms: serverVisibleRooms} = snapshot;
  const {productFilters, viewingProduct} = surface;
  const filteredRooms = useMemo(() => {
    const visible = loading
      ? rooms.filter(room => !selectedProduct || room.product === selectedProduct)
      : productFilters !== undefined ? rooms : serverVisibleRooms;
    return productFilters?.length ? visible.filter(room => productFilters.includes(room.product))
      : viewingProduct ? visible.filter(room => room.product === viewingProduct) : visible;
  }, [loading, selectedProduct, rooms, serverVisibleRooms, productFilters, viewingProduct]);
  const filtered = useMemo(() => filterDirectoryRooms(filteredRooms, roomFilter).sort((a, b) =>
    Number(favorites.includes(b.product)) - Number(favorites.includes(a.product))), [filteredRooms, roomFilter, favorites]);
  const rosters=Object.fromEntries(ratedGames.map(game=>[game,filtered.filter(room=>ratingGameForProduct(room.product)===game).flatMap(room=>room.seats.map(seat=>seat?.profile?.username))]));
  const activeGames=ratedGames.filter(game=>filtered.some(room=>ratingGameForProduct(room.product)===game));
  const ratingsByGame=useRatingsByGame(activeGames,surface.interactive!==false,rosters);
  const sortedRooms=useMemo(()=>orderCompetitiveOpenRooms(filtered,ratingsByGame),[filtered,ratingsByGame]);
  const state = {...snapshot, loading: loading && !snapshot.connectionInterrupted, visibleRooms: sortedRooms};
  const previousVisible = useRef<readonly DirectoryRoom[]>([]);
  const exitTimers = useRef(new Map<string, number>());
  const [exiting, setExiting] = useState<readonly DirectoryRoom[]>([]);
  useEffect(() => () => {exitTimers.current.forEach(timer => {window.clearTimeout(timer);}); exitTimers.current.clear();}, []);
  useLayoutEffect(() => {
    if (snapshot.connection !== 'live' || loading) return;
    const removed = previousVisible.current.filter(room => !liveRoomKeys.has(roomKey(room)));
    previousVisible.current = sortedRooms;
    const returned = new Set<string>();
    if (liveRoomKeys.size) {
      for (const [id, timer] of exitTimers.current) if (liveRoomKeys.has(id)) {
        window.clearTimeout(timer); exitTimers.current.delete(id); returned.add(id);
      }
    }
    if (removed.length || returned.size) {
      const newlyRemoved = removed.filter(room => !exitTimers.current.has(roomKey(room)));
      setExiting(current => [...current.filter(room => !liveRoomKeys.has(roomKey(room))), ...newlyRemoved]);
      for (const room of newlyRemoved) {
        const id = roomKey(room);
        exitTimers.current.set(id, window.setTimeout(() => {
          exitTimers.current.delete(id); setExiting(current => current.filter(item => roomKey(item) !== id));
        }, roomMotionRetention));
      }
    }
  }, [liveRoomKeys, snapshot.connection, loading, sortedRooms]);
  const exitingKeys = useMemo(() => new Set(exiting.map(roomKey)), [exiting]);
  const rows = {...state, visibleRooms: exiting.length
    ? [...sortedRooms, ...exiting.filter(room => !liveRoomKeys.has(roomKey(room)))] : sortedRooms};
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
  const roomFilters=<DirectoryRoomFilters rooms={filteredRooms} value={roomFilter} onChange={changeRoomFilter}/>;
  const filtering = hasDirectoryRoomFilters(roomFilter) || !!surface.productFilters?.length || !!surface.viewingProduct;
  const empty = state.loading || state.visibleRooms.length || state.connectionInterrupted ? null : {
    title: state.connection === 'live' && filtering ? (t('directory.noMatches')) : t(state.connection === 'live' ? 'lobby.empty' : state.connection === 'loading' ? 'lobby.connecting' : state.connection === 'unsupported' ? 'lobby.unsupported' : 'lobby.offline'),
    hint: state.connection === 'live' && filtering ? (t('directory.filterHint')) : t(state.connection === 'live' ? 'lobby.emptyHint' : state.connection === 'loading' ? 'lobby.loadingHint' : state.connection === 'unsupported' ? 'lobby.unsupportedHint' : state.connection === 'missing' ? 'lobby.noService' : 'lobby.offlineHint'),
    action: state.connection === 'loading' || (state.connection === 'live' && !!state.mine) ? undefined : {label: state.connection === 'live' && filtering ? (t('directory.clearFilters')) : t(state.connection === 'live' ? 'lobby.create' : 'lobby.retry'), onClick: () => {if (state.connection !== 'live') service.retry(); else if (filtering) {changeRoomFilter(defaultDirectoryRoomFilters); if (surface.onProductFiltersChange) surface.onProductFiltersChange([]); else surface.onSelect('');} else onOpenForm('create');}},
  };
  return <LobbySurface {...surface} assetUrl={assetUrl} selectedProduct={surface.viewingProduct || state.selectedProduct} connectionWarning={warning} membership={membership} notice={state.notice} roomTools={roomTools} roomFilters={roomFilters}
    beforeGameChange={reason => roomMotion.capture(reason === 'filter')} roomListRef={roomMotion.ref}
    roomList={<DirectoryRoomRows snapshot={rows} service={service} ratingsByGame={ratingsByGame} initialRows={initialRows} arrivals={arrivals} exiting={exitingKeys}/>}
    hasRooms={!!rows.visibleRooms.length} loading={state.loading} emptyState={rows.visibleRooms.length ? null : empty} roomCount={state.loading && !state.visibleRooms.length ? '' : t('lobby.roomCount', {count: state.visibleRooms.length})}
    viewingProduct={surface.viewingProduct} roomCounts={state.connection === 'live' ? state.roomCounts : undefined}
    roomUsersArtwork={assetUrl('assets/room-users.svg')}/>;
}
