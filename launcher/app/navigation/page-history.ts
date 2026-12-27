import {isProductId, isMultiplayerProductId, type ProductId} from '../../src/contracts/product-catalog.mts';
import {accountRoute, LOBBY_PATH} from './addresses';
import {updateSearchParameters} from '../../src/launcher/url-query.mts';
import {localeHome, uiLocaleSearch, type UiLocale} from '../../src/launcher/i18n.mts';
import {resolveRoomInvite, normalizeRoomCode, launcherHomeUrl, PLAYER_HISTORY_KEY, MP_ROOM_HISTORY_KEY, MP_PANEL_HISTORY_KEY, MP_SETTINGS_HISTORY_KEY} from '../../src/launcher/route-state.mts';

export const PAGE_HISTORY_KEY = 'launcherPageHistory';
export const LOCAL_LAYERS_KEY = 'launcherLocalLayers';
export const PAGE_PARENTS = Object.freeze({
  launcher: null, account: 'launcher', profile: 'launcher', directory: 'launcher', 'single-options': 'launcher', 'multi-options': 'directory', room: 'directory',
});
export type Page = keyof typeof PAGE_PARENTS;
type ParentPage = NonNullable<typeof PAGE_PARENTS[Page]>;
export interface PageHistory {version: 1; position: number; page: Page; pagePosition: number; ancestors: Partial<Record<Page, number>>}
export interface PageLocation {pathname: string; search: string; hash: string; state?: unknown}
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function localLayerOwnsPageScroll({pathname, search, hash, state}: PageLocation): boolean {
  const layers = object(object(state)[LOCAL_LAYERS_KEY]);
  return layers.href === pathname + search + hash &&
    Object.values(object(layers.values)).some(entry => object(entry).pageScroll === true);
}

export function readPageHistory(state: unknown): PageHistory | null {
  const source = object(state);
  const entry = object(source[PAGE_HISTORY_KEY]);
  if (entry.version !== 1 || !Number.isSafeInteger(entry.position) || Number(entry.position) < 0 ||
      !Number.isSafeInteger(entry.pagePosition) || Number(entry.pagePosition) < 0 || Number(entry.pagePosition) > Number(entry.position) ||
      typeof entry.page !== 'string' || !Object.hasOwn(PAGE_PARENTS, entry.page) ||
      !entry.ancestors || typeof entry.ancestors !== 'object' || Array.isArray(entry.ancestors)) return null;
  for (const [page, position] of Object.entries(entry.ancestors)) {
    if (!Object.hasOwn(PAGE_PARENTS, page) || !Number.isSafeInteger(position) || position < 0 || position > Number(entry.position)) return null;
  }
  const record = entry as unknown as PageHistory;
  const options = object(source.launcherSurfaceEntry);
  const launcher = record.ancestors.launcher;
  const shelfPosition = record.pagePosition - 1;
  // Existing single-game entries made by Open Options sit immediately above their shelf.
  if (record.page === 'single-options' && options.version === 1 && options.surface === 'options' &&
      typeof options.parentKey === 'string' && launcher !== undefined && launcher < shelfPosition) {
    return {...record, ancestors: {...record.ancestors, launcher: shelfPosition}};
  }
  return record;
}
export function pageOf(location: PageLocation): Page {
  const account = accountRoute(location.pathname);
  if (account) return account;
  const state = object(location.state), options = object(state.launcherSurfaceEntry);
  if (state.launcherClosedPlayerSelection) return 'launcher';
  if (LOBBY_PATH.test(location.pathname)) return options.surface === 'options' ? 'multi-options' : 'directory';
  if (normalizeRoomCode(resolveRoomInvite(new URL(location.pathname + location.search, 'https://launcher.invalid'))?.r)) return 'room';
  const game = new URLSearchParams(location.search).get('game');
  return game && isProductId(game) ? isMultiplayerProductId(game) ? 'multi-options' : 'single-options' : 'launcher';
}
export function pageAddress(location: PageLocation, page: ParentPage, product: ProductId | null, locale: UiLocale): PageLocation {
  const home = launcherHomeUrl(new URL(location.pathname + location.search + location.hash, 'https://launcher.invalid'));
  const directory = page === 'directory';
  home.pathname = new URL(directory ? 'lobby.html' : localeHome(locale), home.origin).pathname;
  if (directory && product && isMultiplayerProductId(product)) home.search = updateSearchParameters(home.search, {game: product});
  return {pathname: home.pathname, search: uiLocaleSearch(home.search, locale, directory), hash: home.hash};
}
/** Only positions are retained, not a second route stack or inferred entry sources. */
export function nextPageHistory(current: PageHistory | null, page: Page, replace: boolean): PageHistory {
  const position = current ? current.position + (replace ? 0 : 1) : 0;
  const ancestors = {...current?.ancestors};
  if (current && current.page !== page) {
    // Home and the shelf share a page kind. Game details return to the shelf entry that opened them.
    ancestors[current.page] = current.page === 'launcher' && page === 'single-options' ? current.position : current.pagePosition;
  }
  return {version: 1, position, page, pagePosition: current?.page === page ? current.pagePosition : position, ancestors};
}
export function parentDistance(current: PageHistory | null): number | null {
  if (!current) return null;
  const parent = PAGE_PARENTS[current.page], position = parent && current.ancestors[parent];
  return typeof position === 'number' && position < current.position ? position - current.position : null;
}
export function initialPageChain(location: PageLocation, product: ProductId | null, locale: UiLocale): Array<PageLocation & {state: Record<string, unknown>}> {
  const leaf = pageOf(location);
  const entries = [{page: leaf, address: location}];
  const parentState = {...object(location.state)};
  for (const key of [PAGE_HISTORY_KEY, LOCAL_LAYERS_KEY, PLAYER_HISTORY_KEY, MP_ROOM_HISTORY_KEY, MP_PANEL_HISTORY_KEY, MP_SETTINGS_HISTORY_KEY,
    'launcherSurfaceEntry', 'launcherTouchEntry', 'launcherInformationDialogs', 'launcherDirectoryForm', 'launcherRoomPanel',
    'launcherRoomSettings', 'launcherRoomProductSelection', 'launcherClosedPlayerSelection', 'launcherGameEntry']) delete parentState[key];
  for (let page = PAGE_PARENTS[leaf]; page; page = PAGE_PARENTS[page]) {
    entries.unshift({page, address: {...pageAddress(location, page, product, locale), state: parentState}});
  }
  let previous: PageHistory | null = null;
  return entries.map(({page, address}) => {
    previous = nextPageHistory(previous, page, false);
    return {...address, state: {...object(address.state), [PAGE_HISTORY_KEY]: previous}};
  });
}
