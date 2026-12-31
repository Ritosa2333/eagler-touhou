import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, type ProductId} from '../contracts/product-catalog.mjs';
import {isValidReplayName} from './replay-files.mjs';

export function replayFilePolicy(product: ProductId) {
  const game = gameIdForProduct(product), mp = isMultiplayerProductId(product);
  const prefix = product === 'th02mp' || product === 'th04mp' || product === 'th05mp' || product === 'th13mp' || product === 'th14mp' || product === 'th15mp' || product === 'th16mp' || product === 'th17mp' || product === 'th128mp' ? product : product === 'th12mp' ? 'th12_mp' : PRODUCT_GAMES[game].replay.prefix;
  const replay = PRODUCT_GAMES[game].replay;
  const replayMount = !mp && 'mount' in replay ? replay.mount : undefined;
  return {prefix, replayMount, fileOnly: product === 'th02' || product === 'hsob', flatReplayDirectory: game === 'th128' || !!replayMount,
    sharedExtensionSlot: ['th09', 'th10'].includes(game) || !mp && game === 'th08',
    validName: (name: string) => product === 'th02mp' || product === 'th04mp' || product === 'th05mp' ? isValidReplayName(prefix,name) && /\.rpy$/i.test(name)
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
