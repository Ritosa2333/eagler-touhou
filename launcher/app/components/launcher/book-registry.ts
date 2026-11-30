import type {GameId} from '../../../src/contracts/product-catalog.mts';

// TH128 registers its assets separately from the main book registry.
export type BookRegistry<Key extends GameId, Value> =
  {[Game in Exclude<Key, 'th128'>]: Value} & {[Game in Extract<Key, 'th128'>]?: Value};
