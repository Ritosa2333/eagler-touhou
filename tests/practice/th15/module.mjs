import {readFile, stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {web} from '../../th15/web/target.mjs';

export const build = resolve(web, process.env.TH15_OUTPUT || 'artifacts/thprac-purple-browser-check');
const assets = resolve(web, 'artifacts/thprac-private-assets');
export const resources = ['/th15.dat', '/unifont.otf', '/msgothic.ttc', '/fonts/cp932.bin'];
const files = new Map([
  ['/module.mjs', resolve(build, 'th15-application.mjs')],
  ['/th15-application.wasm', resolve(build, 'th15-application.wasm')],
  ['/keyboard.mjs', resolve(web, 'sdl-runtime/keyboard.mjs')],
  ...resources.map(path => [path, resolve(assets, path.slice(1))]),
]);

const fixture = `<!doctype html><canvas id="canvas" width="640" height="480"></canvas>
<script type="module">
import create from '/module.mjs';
const core = await create({canvas:document.querySelector('canvas'), eaglerOptions:{thpracEnabled:true, thpracLocale:'en'}});
core.FS.mkdirTree('/fonts');
core.FS.mkdirTree('/save');
for (const path of ${JSON.stringify(resources)}) {
  const response = await fetch(path);
  if (!response.ok) throw Error('Missing ' + path);
  core.FS.writeFile(path, new Uint8Array(await response.arrayBuffer()));
}
window.fixture = core;
</script>`;

export async function serve(html = fixture, port = 0) {
  for (const file of files.values()) {
    const item = await stat(file);
    if (!item.isFile() || item.size === 0) throw Error('Missing TH15 practice input: ' + file);
  }
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      response.setHeader('Cache-Control', 'no-store');
      if (path === '/') return response.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
      if (!files.has(path)) return response.writeHead(404).end();
      response.setHeader('Content-Type', path.endsWith('.mjs') ? 'text/javascript' :
        path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
      response.end(await readFile(files.get(path)));
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  return server;
}
