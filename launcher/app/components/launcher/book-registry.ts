import type {GameId} from '../../../src/contracts/product-catalog.mts';

// TH16 is registered alongside the standard bookshelf from its own artwork.
export type BookRegistry<Key extends GameId, Value> =
  {[Game in Exclude<Key, 'th16' | 'th128'>]: Value} & {[Game in Extract<Key, 'th16' | 'th128'>]?: Value};
