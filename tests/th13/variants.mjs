import {relative, resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';

const all = targets({game: 'th13'});
const local = all.filter(({directory}) => relative(resolve(root, directory), '.') === '');
export const variants = (local.length ? local : all).map(({directory, variant}) => ({
  variant, port: resolve(root, directory), entry: new URL(`../../${directory}/`, import.meta.url),
}));
