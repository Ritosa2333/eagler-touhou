// Run after building TH03: node ports/th03/scripts/random-preview.mjs [port]
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const routes = new Map([
  ['/', ['scripts/random-preview.html', 'text/html; charset=utf-8']],
  ['/th03.data', ['content/th03.data', 'application/octet-stream']],
  ['/native-classic.wasm', ['build-eagler/native-classic.wasm', 'application/wasm']],
  ['/fonts/game.otf', ['build-eagler/fonts/game.otf', 'font/otf']],
  ['/fonts/cp932.bin', ['build-eagler/fonts/cp932.bin', 'application/octet-stream']],
]);
for (const name of ['native-classic.js', 'managed-data.mjs', 'native-text-assets.mjs',
  'story-languages.mjs', 'native-room-selection.mjs', 'native-frame-clock.mjs']) {
  routes.set('/' + name, ['build-eagler/' + name, 'text/javascript']);
}
const server = createServer(async (req, res) => {
  const route = routes.get(new URL(req.url, 'http://localhost').pathname);
  if (!route) return res.writeHead(404).end();
  const bytes = await readFile(resolve(root, route[0]));
  res.writeHead(200, {'Content-Type': route[1], 'Cache-Control': 'no-store'}).end(bytes);
});
server.listen(Number(process.argv[2] || 18364), '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port + '/');
});
