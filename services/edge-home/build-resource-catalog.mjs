import { readFile, readdir, writeFile } from 'node:fs/promises';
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
    add(file.source, file);
  }
}
const site = JSON.parse(await readFile(path.join(args.site, 'site-manifest.json'), 'utf8'));
for (const game of Object.values(site.games)) {
  for (const language of game.languages || []) {
    if (language.pack) add(language.pack.url, language.pack);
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
