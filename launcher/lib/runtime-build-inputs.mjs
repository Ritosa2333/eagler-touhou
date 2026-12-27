import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {isAbsolute, relative, resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {isRuntimeSource} from '../../tools/build/runtime-inputs.mjs';

// Discover the actual build tools. Publication and deployment tools do not change
// a compiled game, and must not invalidate every game's artifact cache.
export function runtimeBuildInputKey(root, game, plan, sdk = process.env.EMSDK_VERSION ?? (['th02','th128'].includes(game) ? '4.0.22' : '6.0.9')) {
  if (!/^[a-z0-9]+$/.test(game) || !/^sha256-[a-f0-9]{64}$/.test(plan?.baseReleaseId ?? '')) throw Error('Invalid Runtime cache inputs');
  const launcher = resolve(root, 'launcher');
  const entryPoints = ['build-runtime-candidate', 'build-runtime', 'package-runtime-release', 'package-cmake-runtime', 'assemble-game-runtime']
    .map(name => `scripts/${name}.mjs`).filter(path => existsSync(resolve(launcher, path)));
  const inputs = buildSync({absWorkingDir: launcher, entryPoints, bundle: true, packages: 'external', platform: 'node',
    format: 'esm', write: false, metafile: true, outdir: 'unused-runtime-inputs', logLevel: 'silent'}).metafile.inputs;
  const tools = Object.keys(inputs).map(path => relative(root, resolve(launcher, path)).replaceAll('\\', '/'))
    .filter(path => path !== 'launcher/lib/runtime-build-inputs.mjs');
  if (tools.some(path => path.startsWith('../') || isAbsolute(path))) throw Error('Runtime build tool is outside the checkout');
  const paths = [...new Set(['ports/' + game, 'ports/' + game + '-mp', 'common',
    'tools/build', ...(game === 'th03' ? ['tools/ports/th03-native-probe'] : []), 'launcher/config', 'launcher/src',
    'launcher/tsconfig.json', 'launcher/tsconfig.runtime.json', 'launcher/package.json', 'launcher/bun.lock',
    'launcher/.bun-version', '.gitmodules', '.gitattributes', ...tools])].sort();
  const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024});
  if (plan.head !== git(['rev-parse', 'HEAD']).trim()) throw Error('Runtime cache plan does not match the source revision');
  // Directory hashes include tests and docs. Filter individual entries using the same rule as release planning.
  const dirty = git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...paths]);
  if (dirty.split('\0').some(entry => entry && isRuntimeSource(entry.slice(3)))) throw Error('Runtime cache requires clean source inputs');
  const sources = git(['ls-tree', '-r', '-z', 'HEAD', '--', ...paths]).split('\0')
    .filter(entry => entry && isRuntimeSource(entry.slice(entry.indexOf('\t') + 1)));
  const identity = {schema: 3, game, base: plan.baseReleaseId, recipe: plan.updates.find(update => update.game === game)?.recipe ?? null,
    node: process.version, sdk, sources};
  // The publisher checks the key format. Cache identity changes belong in schema above.
  return 'launcher-runtime-v2-' + game + '-' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

export function runtimeBuildJobs(environment = process.env, cpus = availableParallelism(), memory = process.platform === 'linux'
  ? readFileSync('/proc/meminfo', 'utf8') : '') {
  if (!environment.EAGLER_BUILD_JOBS) return 1;
  if (environment.EAGLER_BUILD_JOBS === 'auto') {
    const availableGiB = Number(/^MemAvailable:\s+(\d+) kB$/m.exec(memory)?.[1] ?? 0) / 1024 / 1024;
    return Math.max(1, Math.min(4, cpus, Math.floor((availableGiB - 2) / 2)));
  }
  const jobs = Number(environment.EAGLER_BUILD_JOBS);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 64) throw Error('EAGLER_BUILD_JOBS must be auto or an integer from 1 to 64');
  return jobs;
}
