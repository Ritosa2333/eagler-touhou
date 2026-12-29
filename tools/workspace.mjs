#!/usr/bin/env node
import {readRuntimeSources, runtimeSource} from './ports/runtime-sources.mjs';
import { appendFileSync } from 'node:fs';
import { resolve, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const {layout: workspace, builds} = readRuntimeSources();

export const publishedDocs = ['docs/play/', 'docs/dev/self-host/', 'docs/TOUHOU_PROGRESS.md'];
export const frontendInputs = [
  'launcher/', 'common/', ...publishedDocs,
  'tests/runtime/sdl-program-fixture.mjs',
  'native/assets/touch_layout_catalog.json',
  'tests/storage/th128/native-score/score-fixture.mjs',
  'ports/th128/site/runtime/',
  'ports/th143/web/',
];

function checkoutRoots(directories) {
  return [...new Set(directories)].filter(path => !directories.some(dir => path.startsWith(dir + '/')));
}

export function selectedPaths(game, variant = 'normal') {
  const paths = ['tools', ...frontendInputs.map(input =>
    input.endsWith('/') ? input.slice(0, -1) : posix.dirname(input))];
  if (game === 'frontend') return checkoutRoots(paths);
  const entry = builds.games[game];
  if (!entry) throw new Error(`未知作品：${game}。运行 node tools/workspace.mjs list 查看作品。`);
  const variants = variant === 'both' ? ['normal', 'multiplayer'].filter(name => entry.variants[name]) : [variant];
  const repositories = variants.flatMap(name => {
    const definition = entry.variants[name];
    if (!definition || !['normal', 'multiplayer'].includes(name)) throw new Error(`${game} 没有 ${name} 构建。`);
    const {owner} = runtimeSource(game, name, entry, workspace.repositories);
    const base = definition.baseRuntime ? runtimeSource(game, definition.baseRuntime, entry, workspace.repositories).owner : null;
    // A shared Web build can have a separate native multiplayer host.
    const owners = new Set([owner]);
    if (base) owners.add(base);
    if (name === 'multiplayer' && workspace.repositories[game + 'mp']) owners.add(game + 'mp');
    return [...owners].flatMap(id => [id, ...(workspace.checkoutDependencies[id] ?? [])]);
  });
  const directories = repositories.map(name => {
    if (!Object.hasOwn(workspace.repositories, name)) throw new Error(`未登记的源码目录：${name}`);
    return workspace.repositories[name];
  });
  const nativeInputs = directories.flatMap(directory => workspace.nativeInputs[directory] ?? []);
  return checkoutRoots([...paths, 'tests', ...directories, ...nativeInputs]);
}

function runGit(args, options = {}) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}

function main(args) {
  const [command = 'help', game = 'frontend', ...flags] = args;
  const variantFlags = flags.filter(flag => flag.startsWith('--variant='));
  if (flags.some(flag => !flag.startsWith('--variant=')) || variantFlags.length > 1) throw new Error('参数：--variant=normal|multiplayer|both');
  const variant = variantFlags[0]?.slice('--variant='.length) ?? 'normal';
  if (!['normal', 'multiplayer', 'both'].includes(variant)) throw new Error('参数：--variant=normal|multiplayer|both');
  if (command === 'list') {
    console.log('作品\t单人源码\tMP 源码');
    for (const [id, entry] of Object.entries(builds.games)) {
      const path = name => entry.variants[name] ? runtimeSource(id, name, entry, workspace.repositories).directory : '—';
      console.log(`${id}\t${path('normal')}\t${path('multiplayer')}`);
    }
  } else if (command === 'paths' || command === 'select') {
    const paths = selectedPaths(game, variant);
    if (command === 'paths') {
      const list = paths.join('\n');
      console.log(list);
      if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, 'paths<<EAGLER_PATHS\n' + list + '\nEAGLER_PATHS\n');
        if (game === 'frontend') {
          appendFileSync(process.env.GITHUB_OUTPUT, 'published_docs<<EAGLER_DOCS\n' + publishedDocs.join('\n') + '\nEAGLER_DOCS\n');
        }
      }
      return;
    }
    const sparse = runGit(['config', '--bool', 'core.sparseCheckout']);
    if (sparse.status > 1) throw new Error(sparse.stderr.trim());
    if (sparse.stdout.trim() === 'true') {
      const result = runGit(['sparse-checkout', 'add', '--', ...paths], { stdio: 'inherit' });
      if (result.status !== 0) throw new Error('检出未完成；查看上方 Git 信息。');
    } else console.log('当前为完整检出，所需目录已包含在工作区。');
    console.log(`所需目录：${paths.join(', ')}`);
    console.log(game === 'frontend'
      ? '运行 bun install --cwd launcher --frozen-lockfile --ignore-scripts，然后运行 bun run dev。'
      : '见 docs/games.md#' + game + ' 和 docs/design/delivery.md。');
  } else if (command === 'help' || command === '--help') {
    console.log('node tools/workspace.mjs list\nnode tools/workspace.mjs paths th10 --variant=both\nnode tools/workspace.mjs select th10 --variant=both\nnode tools/workspace.mjs select frontend\n\nselect 为稀疏检出增加所需目录，保留已选择的组件。');
  } else throw new Error(`未知命令：${command}。运行 node tools/workspace.mjs help。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
