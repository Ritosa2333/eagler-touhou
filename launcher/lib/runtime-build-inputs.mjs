import {candidateInputs, isRuntimeSourcePath, readRuntimeSources} from '../../tools/ports/runtime-sources.mjs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {isAbsolute, relative, resolve} from 'node:path';
import {buildSync} from 'esbuild';

// Discover the actual build tools. Publication and deployment tools do not change
// a compiled game, and must not invalidate every game's artifact cache.
export function runtimeBuildInputKey(root, game, plan, sdk = process.env.EMSDK_VERSION) {
  if (!/^[a-z0-9]+$/.test(game) || !/^sha256-[a-f0-9]{64}$/.test(plan?.baseReleaseId ?? '')) throw Error('Invalid Runtime cache inputs');
  const launcher = resolve(root, 'launcher');
  const entryPoints = ['build-runtime-candidate', 'build-runtime', 'package-runtime-release', 'package-cmake-runtime', 'assemble-game-runtime']
    .map(name => `scripts/${name}.mjs`).filter(path => existsSync(resolve(launcher, path)));
  const inputs = buildSync({absWorkingDir: launcher, entryPoints, bundle: true, packages: 'external', platform: 'node',
    format: 'esm', write: false, metafile: true, outdir: 'unused-runtime-inputs', logLevel: 'silent'}).metafile.inputs;
  const tools = Object.keys(inputs).map(path => relative(root, resolve(launcher, path)).replaceAll('\\', '/'))
    .filter(path => path !== 'launcher/lib/runtime-build-inputs.mjs');
  if (tools.some(path => path.startsWith('../') || isAbsolute(path))) throw Error('Runtime build tool is outside the checkout');
  const {directories, emsdk, targets} = candidateInputs(game, readRuntimeSources(root));
  const launcherInputs = targets.flatMap(({recipe}) => recipe?.launcherInputs ?? []).map(path => 'launcher/' + path);
  const paths = [...new Set([...directories, ...launcherInputs, 'common', 'tools/build',
    'tools/ports/runtime-builds.json', 'tools/ports/workspace.json', 'tools/ports/runtime-sources.mjs',
    ...(game === 'th03' ? ['tools/ports/th03-native-probe'] : []), 'launcher/config', 'launcher/src/contracts',
    'launcher/tsconfig.json', 'launcher/tsconfig.runtime.json', 'launcher/package.json', 'launcher/bun.lock',
    'launcher/.bun-version', '.gitmodules', '.gitattributes', ...tools])].sort();
  const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024});
  if (plan.head !== git(['rev-parse', 'HEAD']).trim()) throw Error('Runtime cache plan does not match the source revision');
  // A directory tree ID rolls up docs and tests too. Use the same predicate
  // on individual Git objects and on both sides of a working tree rename.
  const changes = git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...paths]);
  const dirty = changes.split('\0').find(row => row && isRuntimeSourcePath(row.slice(3)));
  if (dirty) throw Error('Runtime cache requires clean source inputs: ' + dirty.slice(3));
  const sources = git(['ls-tree', '-rz', plan.head, '--', ...paths]).split('\0')
    .filter(row => row && isRuntimeSourcePath(row.slice(row.indexOf('\t') + 1)));
  const identity = {schema: 3, game, base: plan.baseReleaseId, recipe: plan.updates.find(update => update.game === game)?.recipe ?? null,
    node: process.version, sdk: sdk ?? emsdk, sources};
  return 'launcher-runtime-v3-' + game + '-' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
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
