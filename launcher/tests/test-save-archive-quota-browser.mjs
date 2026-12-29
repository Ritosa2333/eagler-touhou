// Run with EAGLER_CHROME_PATH set to a local Chromium binary.
// The file port models TH15's per-command persistence. Chromium supplies the
// quota failure, IndexedDB transactions and subsequent cold reads.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../lib/chromium-executable.mjs';
import {authoredSourcesPlugin} from './react-main/authored-sources.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const bundle = await build({
  absWorkingDir:project, write:false, bundle:true, platform:'browser', format:'iife', globalName:'api',
  stdin:{resolveDir:project, loader:'ts', contents:`
    export {createFileActions} from './app/services/files.ts';
    export {readLocalManagedFiles} from './app/services/local-save-storage.ts';
    export {zipSync} from 'fflate';
  `},
  plugins:[authoredSourcesPlugin(project)],
});
const server = createServer((_, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end('<!doctype html><title>Save import</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable(),
    args:['--no-sandbox', '--disable-background-networking']});
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.goto(origin);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const cdp = await page.createCDPSession();
  await cdp.send('Storage.overrideQuotaForOrigin', {origin, quotaSize:1024*1024});
  const result = await page.evaluate(async () => {
    const root = '/savesth15';
    async function persist(path, bytes) {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(root, 21);
        request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('FILE_DATA', 'readwrite');
          const store = tx.objectStore('FILE_DATA'), key = root + '/' + path;
          if (bytes) store.put({mode:0x81a4, contents:Uint8Array.from(bytes), timestamp:new Date()}, key);
          else store.delete(key);
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
      } finally {db.close();}
    }
    const score = 'scoreth15.dat', created = 'autosave/save0_0.dat', large = 'autosave/save0_1.dat';
    await persist(score, [0,255,3]);
    await persist(large, [2,7]);
    await persist('autosave/save3_4.dat', [42]);
    const read = selection => api.readLocalManagedFiles('th15', 'ja', indexedDB, selection);
    const snapshot = async () => Object.fromEntries((await read(() => true)).map(file => [file.path, [...file.bytes]]));
    const before = await snapshot();
    let partial, failure;
    const access = {
      async send(command, {path, bytes}) {
        if (command === 'list') return {files:await read()};
        if (command === 'read') return {bytes:[...(await read(path))[0].bytes]};
        if (command !== 'write' && command !== 'remove') throw Error(command);
        if (path === large && bytes?.length > 1024*1024) partial = await snapshot();
        await persist(path, bytes);
        return {};
      },
      // Every read above opens the committed database afresh.
      async restart() {return access;},
      async retire() {throw Error('Unexpected import success');},
    };
    const actions = api.createFileActions({
      translate:key => key, feedback:{playerStatus() {}},
      runtime:{getSnapshot:() => ({game:'th15',epoch:1,ready:true,runtimeVariant:'normal'}),
        withFileSession:(_, operation) => operation(access)},
      captureRead:() => ({language:'ja', isCurrent:() => true}),
      captureImportContext:() => ({assertRuntimeOwnership() {}}),
      async prepareFiles() {},
    });
    // An incompressible final file cannot fit the scoped one-MiB quota.
    const data = new Uint8Array(3*1024*1024);
    for (let i=0; i<data.length; i+=65536) crypto.getRandomValues(data.subarray(i, i+65536));
    const archive = api.zipSync({[score]:Uint8Array.of(9,1), [created]:Uint8Array.of(5), [large]:data}, {level:0});
    try {await actions.importFile('save', new File([archive], 'backup.zip'), 'th15');}
    catch (error) {failure = error.name;}
    return {before, partial, failure, after:await snapshot()};
  });
  assert.deepEqual(result.before, {'scoreth15.dat':[0,255,3], 'autosave/save0_1.dat':[2,7], 'autosave/save3_4.dat':[42]});
  assert.deepEqual(result.partial, {...result.before, 'scoreth15.dat':[9,1], 'autosave/save0_0.dat':[5]});
  assert.equal(result.failure, 'QuotaExceededError');
  assert.deepEqual(result.after, result.before);
  console.log(JSON.stringify(result));
} finally {
  await browser?.close();
  server.close();
}
