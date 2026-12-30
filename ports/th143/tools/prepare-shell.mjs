import {mkdir, copyFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const port = resolve(import.meta.dirname, '..'), common = resolve(process.env.EAGLER_COMMON_ROOT || resolve(port, '../../common'), 'browser');
await mkdir(resolve(port, 'web/shared'), {recursive: true});
for (const name of ['directory-keyboard.mjs', 'keyboard-input-bridge.mjs', 'keyboard-owners.mjs', 'direct-input-bridge.mjs', 'local-replay.mjs', 'ordinary-frame.mjs'])
  await copyFile(resolve(common, name), resolve(port, 'web/shared', name));
await writeFile(resolve(port, 'web/manifest.json'), JSON.stringify({game: 'th143', protocol: 'eagler-touhou/1', features: {thprac: true, languages: false, focusHitbox: false}}, null, 2) + '\n');
