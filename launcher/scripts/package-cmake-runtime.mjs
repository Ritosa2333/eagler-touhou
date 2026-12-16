import {hasPracticeBindings} from '../lib/runtime-build-profiles.mjs';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const [game, directory] = process.argv.slice(2);
if (!['th06', 'th07'].includes(game) || !directory) throw Error('Expected GAME BUILD_DIRECTORY');
const root = resolve(directory), files = {};
const commands = await readFile(resolve(root, 'compile_commands.json'), 'utf8');
if (!commands.includes('TH_EXTERNAL_ASSETS')) throw Error('Original-file Runtime must be built without embedded DATA');
const manifest = {game, protocol: 'eagler-touhou/1', features: {
  languages: commands.includes('-DTH_ENABLE_THCRAP'),
  thprac: hasPracticeBindings(game, commands),
  focusHitbox: game === 'th06',
}};
await writeFile(resolve(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const name of [`${game}.html`, `${game}.js`, `${game}.wasm`, 'manifest.json']) {
  const bytes = await readFile(resolve(root, name));
  files[name] = {bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
}
await writeFile(resolve(root, 'runtime-files.json'), JSON.stringify({schema: 'eagler-touhou/runtime-directory/1', files}, null, 2) + '\n');
