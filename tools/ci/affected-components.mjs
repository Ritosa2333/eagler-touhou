import {candidateInputs, readRuntimeSources} from '../ports/runtime-sources.mjs';
import {appendFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {frontendInputs} from '../workspace.mjs';

const sourceInputs = ['tools/ports/runtime-sources.mjs', 'tools/ports/runtime-builds.json', 'tools/ports/workspace.json'];

export function frontendAffected(files) {
  const inputs = [...frontendInputs, ...sourceInputs, 'tools/workspace.mjs', 'tools/browser/', 'tools/testing/', 'tools/ci/', '.github/workflows/'];
  return files === null || files.some(file =>
    inputs.some(input => input.endsWith('/') ? file.startsWith(input) : file === input));
}

export function affectedComponents(files, workspace, builds) {
  const runtimes = [...new Set(Object.entries(workspace.repositories)
    .filter(([key, value]) => value.startsWith('ports/')).map(([, value]) => value))];
  const services=Object.values(workspace.repositories).filter(value=>value.startsWith('services/'));
  const all = ['launcher', workspace.repositories.common, ...runtimes, ...services];
  if (files === null) return all.sort();
  const affected = new Set(['launcher']);
  if (files.some(file => file.startsWith('common/') || file.startsWith('tools/build/') ||
      file.startsWith('launcher/config/') || sourceInputs.includes(file))) return all.sort();
  for (const directory of runtimes) if (files.some(file => file === directory || file.startsWith(directory + '/'))) affected.add(directory);
  for (const directory of services) if (files.some(file => file === directory || file.startsWith(directory + '/'))) affected.add(directory);
  if (files.includes('docs/dev/relay-deploy.md')) affected.add(workspace.repositories.relay);
  const tested = new Set();
  for (const file of files) {
    if (!file.startsWith('tests/')) continue;
    const [, scope, game] = file.split('/', 3);
    tested.add(Object.hasOwn(builds.games, scope) ? scope : game);
  }
  // Ordinary and MP fixes require semantic review together, even when the
  // source branches were imported into two directories.
  for (const game of Object.keys(builds.games)) {
    const {directories, workspaceInputs} = candidateInputs(game, {layout: workspace, builds});
    if (tested.has(game) || directories.some(directory => affected.has(directory)) ||
        workspaceInputs.some(path => files.includes(path))) {
      for (const directory of directories) affected.add(directory);
    }
  }
  return [...affected].sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(import.meta.dirname, '../..');
  const {layout: workspace, builds} = readRuntimeSources();
  const base = process.env.EAGLER_CI_BASE || '';
  const files = base === 'refs/remotes/origin/main' || (/^[a-f0-9]{40,64}$/i.test(base) && !/^0+$/.test(base))
    // A whole-repository import exceeds Node's default 1 MiB stdout buffer.
    ? execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'], {cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).split('\0').filter(Boolean)
    : null;
  const affected = affectedComponents(files, workspace, builds);
  const result = JSON.stringify(affected);
  if (process.env.GITHUB_OUTPUT) {
    const extra = Object.keys(builds.games).flatMap(game => {
      const {directories, extraDirectories} = candidateInputs(game, {layout: workspace, builds});
      return directories.some(directory => affected.includes(directory)) ? extraDirectories : [];
    });
    const checkout = [...new Set(['tools', 'common', ...affected, ...extra])].join('\n');
    await appendFile(process.env.GITHUB_OUTPUT, `affected=${result}\nfrontend=${frontendAffected(files)}\ncheckout<<EAGLER_SCOPE\n${checkout}\nEAGLER_SCOPE\n`);
  }
  console.log(result);
}
