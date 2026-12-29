import {test} from 'node:test';
import {relative, resolve} from 'node:path';
import {root, targets} from '../../tools/ports/inputs.mjs';

// npm and ports:check start inside one source checkout. Root checks exercise both.
const sources = targets({game: 'th12'});
const local = sources.filter(({directory}) => !relative(resolve(root, directory), process.cwd()));
export const checkouts = (local.length ? local : sources).map(({directory, variant}) => ({
  directory, variant, entry: new URL(`../../${directory}/`, import.meta.url),
  check: (name, fn) => test(`th12/${variant} ${name}`, fn),
}));
