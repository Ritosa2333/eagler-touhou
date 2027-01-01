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
  const {replay} = PRODUCT_GAMES[game];
  const prefix = product === 'th05mp' || product === 'th13mp' || product === 'th14mp' || product === 'th15mp' || product === 'th17mp' ? product : product === 'th12mp' ? 'th12_mp' : replay.prefix;
  return {prefix, folders: !('folders' in replay) || replay.folders, sharedExtensionSlot: ['th09', 'th10'].includes(game) || !mp && game === 'th08',
    validName: (name: string) => product === 'th05mp' ? /^th05mp_(?:\d{2}|ud[0-9a-f]{4})\.rpy$/i.test(name)
      : product === 'th12mp' ? /^th12_mp_[a-z0-9_-]+\.rpy$/i.test(name)
      : isValidReplayName(prefix, name) || product === 'th13mp' && isValidReplayName('th13', name) || product === 'th15mp' && isValidReplayName('th15', name)};
}

/** Compatibility with the shipped native IDBFS namespaces, not a new store. */
export function replayStorageLocation(product: ProductId, language = 'ja') {
  const game = gameIdForProduct(product), mp = isMultiplayerProductId(product);
  const storage = PRODUCT_GAMES[game].storage;
  const suffix = mp ? (['th06', 'th07', 'th08', 'th10'].includes(game) ? '-multiplayer' : 'mp') : '';
  const database = storage.saveRoot + suffix;
  const localized = game === 'th10' || game === 'th16' || game === 'th20';
  const directory = language === 'lang_zh-hans' ? '/chs' : '/jp';
  const root = (game === 'th12' ? storage.saveRoot : database) + (localized ? directory : '');
  // An independent replay mount stores files at its root. Save readers still use database/root.
  const mount = 'replayRoot' in storage ? storage.replayRoot + suffix : undefined;
  return {game, database, root, replayDatabase: mount ?? database, replayRoot: mount ?? root + '/replay',
    ...replayFilePolicy(product)};
}
