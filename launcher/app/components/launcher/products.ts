import {bookGameArtwork} from './book-artwork';
import {PRODUCT_GAMES, gameIdForProduct, isMultiplayerProductId, type ProductId, type GameId} from '../../../src/contracts/product-catalog.mts';
const shortTitles:Record<GameId,string>={hsob:'珠',th01:'灵',th02:'封',th03:'梦',th04:'幻',th05:'怪',thsss:'夏',th06:'红',th07:'妖',th075:'萃',th08:'永',th09:'花',th10:'风',th11:'地',th12:'星',th128:'战',th13:'神',th14:'针',th143:'逆',th15:'绀',th155:'凭',th16:'天',th17:'兽',th19:'园',th20:'锦'};
export const bookGameShortTitle=(game:GameId)=>shortTitles[game];

/** Host/publication decides membership and URLs before constructing this view data. */
export interface LibraryProduct {
  id: ProductId;
  gameId: GameId;
  title: string;
  subtitle: string;
  shortTitle: string;
  number: string;
  multiplayer: boolean;
  artwork: string | null;
  href: string;
  hidden?: boolean;
  presentation?: {positionPercent: number; artBrightness: number; artSaturation: number; glowBrightness: number; glowSaturation: number};
  sourceRepository?: string;
  portCredit?: Readonly<{project: string; url: string; notice: string}>;
}

export function isPc98Product(product: Pick<LibraryProduct, 'number'>): boolean {
  const number = Number(product.number);
  return Number.isInteger(number) && number <= 5;
}

type BookGameKind = 'versus' | 'original' | 'fighting';
export function bookGameKind(id: GameId): BookGameKind {
  const game = PRODUCT_GAMES[id];
  if ('inputProfile' in game && game.inputProfile === 'fighting') return 'fighting';
  if ('multiplayer' in game && game.multiplayer.gameplay === 'versus') return 'versus';
  return 'original';
}

export type BookWorkCategory = 'pc98' | 'windows' | 'spin-off' | 'doujin';

function bookWorkSeries(product: Pick<LibraryProduct, 'number'>): BookWorkCategory {
  if (!/^\d+(?:\.\d+)?$/.test(product.number)) return 'doujin';
  if (isPc98Product(product)) return 'pc98';
  return Number.isInteger(Number(product.number)) ? 'windows' : 'spin-off';
}

// The first category is the default sidebar group for a direct detail link.
export function bookWorkCategories(product: Pick<LibraryProduct, 'gameId' | 'number'>): readonly [BookWorkCategory, ...BookWorkCategory[]] {
  return [bookWorkSeries(product)];
}

export type MultiplayerGroup = BookGameKind | 'pc98' | 'doujin';
export function multiplayerGroup(product: Pick<LibraryProduct, 'gameId'>): MultiplayerGroup {
  const series = bookWorkSeries(PRODUCT_GAMES[product.gameId]);
  if (series === 'doujin') return 'doujin';
  const kind = bookGameKind(product.gameId);
  return kind === 'original' && series === 'pc98' ? 'pc98' : kind;
}

const multiplayerGroups = ['versus', 'fighting', 'original', 'pc98', 'doujin'] as const;

export const multiplayerGroupLabelKey = (group: MultiplayerGroup) =>
  group === 'pc98' || group === 'doujin' ? `library.category.${group}` as const : `directory.group.${group}` as const;

export function groupMultiplayerWorks<T extends Pick<LibraryProduct, 'gameId'>>(works: readonly T[], {reserveDoujin = false} = {}) {
  return multiplayerGroups
    .map(id => ({id, products: works.filter(work => multiplayerGroup(work) === id)}))
    .filter(group => group.products.length > 0 || (reserveDoujin && group.id === 'doujin'));
}

export function compareWorkNumbers(a: Pick<LibraryProduct, 'number'>, b: Pick<LibraryProduct, 'number'>) {
  const left = Number(a.number), right = Number(b.number);
  if (Number.isNaN(left)) return Number.isNaN(right) ? a.number.localeCompare(b.number, 'en') : 1;
  return Number.isNaN(right) ? -1 : left - right;
}

/** Same catalog fields as lib/frontend-assets.mjs; no copied product list. */
export function createLibraryProducts(ids: readonly ProductId[], assetUrl: (path: string) => string, hrefForProduct: (id: ProductId) => string): LibraryProduct[] {
  return ids.map(id => {
    const gameId = gameIdForProduct(id), game = PRODUCT_GAMES[gameId], support = game.support;
    const artwork = bookGameArtwork(gameId);
    return {
      id, gameId, title: game.title, subtitle: game.subtitle, shortTitle:bookGameShortTitle(gameId) ?? '', number: game.number,
      multiplayer: isMultiplayerProductId(id),
      artwork: artwork.startsWith('/') || /^\w+:/.test(artwork) ? artwork : assetUrl(artwork),
      href: hrefForProduct(id),
      presentation: 'cardPresentation' in game ? game.cardPresentation : undefined,
      sourceRepository: 'sourceRepository' in support ? support.sourceRepository : undefined,
      portCredit: 'portCredit' in support ? support.portCredit : undefined,
    };
  });
}
