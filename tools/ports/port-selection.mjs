import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';

/** An explicit request must be covered in full by this check and mode. */
export function selectedPortGames(available = Object.keys(PRODUCT_GAMES), env = process.env, check = 'this check') {
  if (!available.length) throw new Error('No applicable games for ' + check);
  const value = env.EAGLER_PORT_CHECK_GAMES;
  if (value === undefined) return [...available];
  const selected = JSON.parse(value);
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length)
    throw new Error('EAGLER_PORT_CHECK_GAMES must be a nonempty JSON array of distinct games');
  const missing = selected.filter(game => !available.includes(game) || !Object.hasOwn(PRODUCT_GAMES, game));
  if (missing.length) throw new Error('Unavailable games for ' + check + ': ' + JSON.stringify(missing));
  return available.filter(game => selected.includes(game));
}
