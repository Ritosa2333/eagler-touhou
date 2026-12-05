import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const args = process.argv.slice(2);
const check = args.includes('--check'), targets = args.filter(arg => arg !== '--check');
if (!targets.length) throw Error('usage: node common/tools/sync-pc98-palette.mjs [--check] TARGET.mjs ...');
const source = '// Generated from common/browser/pc98-palette.mjs by common/tools/sync-pc98-palette.mjs.\n' +
  (await readFile(new URL('../browser/pc98-palette.mjs', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
for (const target of targets) {
  const path = resolve(target);
  if (check) {
    if ((await readFile(path, 'utf8')).replaceAll('\r\n', '\n') !== source) throw Error('PC-98 palette drift: ' + path);
  } else await writeFile(path, source);
}
