import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname, resolve, sep} from 'node:path';
import {runtimeDocumentObservationScript} from '../../../../launcher/tests/support/runtime-document-observation.mjs';
import {web} from '../target.mjs';

const mediaTypes = {
  '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2',
};

export async function launcherServer(directory = process.env.TH15_BROWSER_SITE || 'artifacts/architecture-preview/site') {
  const site = resolve(web, directory);
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const file = resolve(site, path === '/' ? 'index.html' : '.' + path);
      if (!file.startsWith(site + sep)) return response.writeHead(403).end();
      const info = await stat(file);
      if (!info.isFile()) return response.writeHead(404).end();
      response.writeHead(200, {
        'Content-Type': mediaTypes[extname(file)] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      });
      createReadStream(file).pipe(response);
    } catch (error) {
      response.writeHead(404).end(String(error));
    }
  });
  await new Promise((accept, reject) => server.once('error', reject).listen(0, '127.0.0.1', accept));
  return {
    site, url: 'http://127.0.0.1:' + server.address().port + '/',
    close: () => new Promise(accept => server.close(accept)),
  };
}

export async function startLauncherPage(browser, options = {}) {
  const page = await browser.newPage(options);
  const observation = runtimeDocumentObservationScript();
  if (observation) await page.addInitScript(observation);
  await page.addInitScript(() => {
    localStorage.setItem('eagler-touhou-game-options-v1-th15', JSON.stringify({
      music: 'midi', musicPreferenceExplicit: true, options: {touchEnabled: false},
    }));
  });
  return page;
}

export function runtimeFrame(page) {
  return page.frames().find(frame => frame.parentFrame() === page.mainFrame() &&
    (frame.name() === 'gameFrame' || frame.url().includes('/runtime/th15/th15.html') || frame.url().startsWith('blob:')));
}

async function dispatch({command, args, tap}) {
  const frame = document.querySelector('#gameFrame');
  const url = globalThis.__originalRuntimeDocumentObservation?.url(frame) || frame.src;
  const epoch = Number(new URL(url).searchParams.get('runtimeEpoch'));
  function send(fields) {
    return new Promise((accept, reject) => {
      const request = 'test-' + crypto.randomUUID();
      function receive(event) {
        if (event.source !== frame.contentWindow || event.origin !== location.origin || event.data?.request !== request) return;
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        if (event.data.ok) accept(event.data);
        else reject(Error(event.data.error));
      }
      const timer = setTimeout(() => {
        window.removeEventListener('message', receive);
        reject(Error('RPC timeout ' + command));
      }, 30000);
      window.addEventListener('message', receive);
      frame.contentWindow.postMessage({protocol: 'eagler-touhou/1', game: 'th15', epoch, command, request, ...fields}, location.origin);
    });
  }
  if (!tap) return send(args);
  // Count frames in the page so slow host IPC cannot turn a tap into a repeat.
  const core = frame.contentWindow.Module;
  const ticks = async () => {
    const until = core._th15_frame() + 3;
    const start = performance.now();
    while (core._th15_frame() < until) {
      if (performance.now() - start > 30000) throw Error('Keyboard frame timeout');
      await new Promise(accept => setTimeout(accept, 0));
    }
  };
  await send({...args, down: true});
  try { await ticks(); } finally { await send({...args, down: false}); }
  await ticks();
}

export const rpc = (page, command, args = {}) => page.evaluate(dispatch, {command, args});
export const tapKey = (page, code) => page.evaluate(dispatch, {command: 'keyboard', args: {code}, tap: true});
