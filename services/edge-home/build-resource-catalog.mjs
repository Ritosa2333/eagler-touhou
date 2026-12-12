import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const match = /^--([^=]+)=(.+)$/.exec(arg);
  if (!match) throw new Error(`参数需要 --name=value：${arg}`);
  return [match[1], match[2]];
}));
if (!args.site || !args.output) throw new Error('需要 --site 和 --output');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip', '.ogg': 'audio/ogg', '.mid': 'audio/midi', '.otf': 'font/otf', '.ttf': 'font/ttf', '.ttc': 'font/collection' };
const catalog = {};
function add(relative, file) {
  if (!/^(games|shared|runtime)\//.test(relative) || relative.split('/').includes('..') || /[?#\\]/.test(relative)) throw new Error(`非法路径：${relative}`);
  if (!/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) || file.bytes < 0) throw new Error(`非法内容身份：${relative}`);
  const asset = { key: `sha256/${file.sha256}`, bytes: file.bytes, sha256: file.sha256, contentType: types[path.extname(relative)] || 'application/octet-stream' };
  if (catalog['/' + relative] && catalog['/' + relative].sha256 !== asset.sha256) throw new Error(`冲突路径：${relative}`);
  catalog['/' + relative] = asset;
}
for (const name of await readdir(args.site)) {
  if (!name.endsWith('.package.json')) continue;
  const pkg = JSON.parse(await readFile(path.join(args.site, name), 'utf8'));
  for (const file of Object.values(pkg.files)) {
    if (/^assets\/fonts\/[A-Za-z0-9._-]+\.(?:ttc|ttf|otf)$/.test(file.source)) continue;
    if (!file.parts) add(file.source, file);
    else for (const part of file.parts) add(part.source, part);
  }
}
const site = JSON.parse(await readFile(path.join(args.site, 'site-manifest.json'), 'utf8'));
for (const game of Object.values(site.games)) {
  for (const language of game.languages || []) {
    if (language.pack) add(language.pack.url, language.pack);
  }
}

async function readLanguageDescriptor(relative) {
  try {
    return await readFile(path.join(args.site, relative));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const origin of JSON.parse(args['resource-origins'] || '[]')) {
    const base = new URL(origin);
    if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Invalid resource origin');
    try {
      const response = await fetch(new URL('/' + relative, base), {
        headers: { 'Accept-Encoding': 'identity' }, redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
      const size = Number(response.headers.get('content-length'));
      if (!response.ok || size < 1 || size > 64 * 1024) {
        await response.body?.cancel();
        continue;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === size) return bytes;
    } catch {
      // Another configured node may own this generation.
    }
  }
  throw new Error('Missing published TH12.8 language descriptor: ' + relative);
}

const th128Languages = site.games.th128?.th128LanguagePacks;
if (th128Languages) {
  const editions = Object.entries(th128Languages.normal);
  if (th128Languages.multiplayer) editions.push(['lang_zh-hans', th128Languages.multiplayer]);
  for (const [locale, relative] of editions) {
    const revision = /^games\/th128\/languages\/([a-f0-9]{16})\/language\.package\.json$/.exec(relative)?.[1];
    if (!revision) throw new Error('Invalid TH12.8 language descriptor path');
    const bytes = await readLanguageDescriptor(relative);
    const descriptor = JSON.parse(bytes);
    if (descriptor.schema !== 'eagler-touhou/th128-language/1' || descriptor.game !== 'th128' ||
        descriptor.locale !== locale || descriptor.revision !== revision || !Array.isArray(descriptor.file?.parts) ||
        !descriptor.file.parts.length) throw new Error('Invalid TH12.8 language descriptor: ' + relative);
    add(relative, { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    for (const part of descriptor.file.parts) {
      if (typeof part.sha256 !== 'string' || part.source !== `objects/${part.sha256.slice(0, 2)}/${part.sha256}.bin` ||
          part.bytes < 1 || part.bytes > 15_728_640) throw new Error('Invalid TH12.8 language part: ' + relative);
      add(path.posix.join(path.posix.dirname(relative), part.source), part);
    }
  }
}
const runtime = JSON.parse(await readFile(path.join(args.site, 'runtime-manifest.json'), 'utf8'));
for (const group of runtime.groups) {
  for (const generation of [group.current, ...(group.previous || [])]) {
    if (!/^[a-f0-9]{64}$/.test(generation.generation)) throw new Error('非法 Runtime 代次');
    for (const file of generation.files) add(`${group.root}${generation.generation}/${file.path}`, file);
  }
}
await writeFile(args.output, JSON.stringify(catalog) + '\n');
console.log(`资源清单：${Object.keys(catalog).length} 个路径`);
