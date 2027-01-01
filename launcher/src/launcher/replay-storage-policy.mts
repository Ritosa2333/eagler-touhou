import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, type ProductId} from '../contracts/product-catalog.mjs';
import {isValidReplayName} from './replay-files.mjs';

export type SaveLanguage = 'ja' | 'lang_zh-hans';

/** Only distinguish languages when the native save mounts actually differ. */
export function saveDirectoryLanguage(product: ProductId, language: string): SaveLanguage | undefined {
  const jp = replayStorageLocation(product, 'ja'), chs = replayStorageLocation(product, 'lang_zh-hans');
  if (jp.database === chs.database && jp.root === chs.root) return undefined;
  return language === 'lang_zh-hans' ? 'lang_zh-hans' : 'ja';
}

export function replayFilePolicy(product: ProductId) {
  const game = gameIdForProduct(product), mp = isMultiplayerProductId(product);
  const prefix = product === 'th05mp' || product === 'th13mp' || product === 'th14mp' || product === 'th15mp' || product === 'th17mp' ? product : product === 'th12mp' ? 'th12_mp' : PRODUCT_GAMES[game].replay.prefix;
  return {prefix, sharedExtensionSlot: ['th09', 'th10'].includes(game) || !mp && game === 'th08',
    validName: (name: string) => product === 'th05mp' ? /^th05mp_(?:\d{2}|ud[0-9a-f]{4})\.rpy$/i.test(name)
      : product === 'th12mp' ? /^th12_mp_[a-z0-9_-]+\.rpy$/i.test(name)
      : isValidReplayName(prefix, name) || product === 'th13mp' && isValidReplayName('th13', name) || product === 'th15mp' && isValidReplayName('th15', name)};
}

/** Compatibility with the shipped native IDBFS namespaces, not a new store. */
export function replayStorageLocation(product: ProductId, language = 'ja') {
  const game = gameIdForProduct(product), mp = isMultiplayerProductId(product);
  const database = PRODUCT_GAMES[game].storage.saveRoot + (mp ? (['th06', 'th07', 'th08', 'th10'].includes(game) ? '-multiplayer' : 'mp') : '');
  const root = game === 'th12' ? PRODUCT_GAMES[game].storage.saveRoot : database;
  const localized = game === 'th10' || game === 'th16' || game === 'th20';
  const directory = language === 'lang_zh-hans' ? '/chs' : '/jp';
  return {game, database, root: localized ? root + directory : root, ...replayFilePolicy(product)};
}
