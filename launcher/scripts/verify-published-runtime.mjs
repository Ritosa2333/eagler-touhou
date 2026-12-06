import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout} from 'node:timers/promises';

const [origin, ...archives] = process.argv.slice(2);
if (!origin || !archives.length) throw new Error('Usage: verify-published-runtime.mjs SITE RUNTIME_RELEASE_JSON [...]');
const releases = await Promise.all(archives.map(async path => JSON.parse(await readFile(path, 'utf8'))));

async function fetchPublic(path) {
  const response = await fetch(new URL(path, origin), {cache: 'no-store', signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error(`${response.url}: HTTP ${response.status}`);
  return response;
}

async function verify() {
  const [site, runtimes] = await Promise.all(['site-manifest.json', 'runtime-manifest.json']
    .map(async path => (await fetchPublic(path)).json()));
  for (const release of releases) {
    for (const [game, update] of Object.entries(release.games)) {
      for (const field of ['runtime', 'multiplayerRuntime']) {
        const expected = update[field], actual = site.games[game]?.[field];
        if (!expected && !actual) continue;
        const entry = `${game}.html`;
        const path = `${expected?.root}/${entry}`;
        if (!expected || !actual || new URL(actual, origin).href.split('?')[0] !== new URL(path, origin).href) {
          throw new Error(`${game}: public ${field} differs from the tested release (expected ${path}, found ${actual})`);
        }
        const group = runtimes.groups.find(group => group.root + group.current.generation === expected.root);
        const identity = expected.files[entry];
        if (group?.current.entry !== entry || !group.current.files.some(file =>
          file.path === entry && file.sha256 === identity.sha256 && file.bytes === identity.bytes)) {
          throw new Error(`${game}: public Runtime Manifest differs from the tested generation`);
        }
        const bytes = Buffer.from(await (await fetchPublic(path)).arrayBuffer());
        if (bytes.length !== identity.bytes || createHash('sha256').update(bytes).digest('hex') !== identity.sha256) {
          throw new Error(`${game}: public ${field} entry differs from its tested bytes`);
        }
        console.log(`${game} ${field}: ${expected.generation}`);
      }
    }
  }
}

for (let attempt = 0; ; attempt++) {
  try { await verify(); break; }
  catch (error) {
    if (attempt === 2) throw error;
    console.error(error.message);
    await setTimeout(10000);
  }
}
