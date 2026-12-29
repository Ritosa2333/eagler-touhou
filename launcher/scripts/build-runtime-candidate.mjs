import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {preparePc98CandidateInputs, verifyPc98ResourceReuse} from '../lib/pc98-candidate-inputs.mjs';
import {candidateInputs, readRuntimeSources} from '../../tools/ports/runtime-sources.mjs';

const builders = {pc98, cmake, portable, th02, th05, th09, th12, th128, th14, th143, th19, thsss};
const sources = readRuntimeSources();
const supported = Object.keys(sources.builds.games).filter(game =>
  Object.hasOwn(PRODUCT_GAMES, game) && Object.hasOwn(builders, sources.builds.games[game].candidate)).sort();
const reuseRecipes = new Map([['th12', 'crash-reporter']]);
const canBuild = ({game, recipe}) => supported.includes(game) &&
  (!recipe || recipe === reuseRecipes.get(game));
if (process.argv.length === 3 && process.argv[2] === '--list') {
  console.log(JSON.stringify(supported));
  process.exit(0);
}
if (process.argv.length === 4 && process.argv[2] === '--missing') {
  const {updates} = JSON.parse(await readFile(process.argv[3], 'utf8'));
  console.log(JSON.stringify(updates.filter(update => !canBuild(update)).map(({game}) => game)));
  process.exit(0);
}

function candidate(game, registry) {
  const input = candidateInputs(game, registry);
  if (!canBuild({game}) || !Object.hasOwn(builders, input.candidate)) throw new Error(`A verified CI packaging recipe is required for ${game}`);
  if (!!PRODUCT_GAMES[game].multiplayerRuntime !== (input.targets.length === 2)) {
    throw new Error(`${game}: multiplayer build mismatch`);
  }
  if (input.candidate === 'th128' && !input.targets.find(target => target.variant === 'multiplayer')?.definition.baseRuntime) {
    throw new Error(`${game}: missing base Runtime`);
  }
  return input;
}

if (process.argv.length === 4 && process.argv[2] === '--sources') {
  const games = JSON.parse(process.argv[3]);
  console.log(JSON.stringify(Object.fromEntries(games.map(game => {
    const {candidate: builder, emsdk, directories, extraDirectories} = candidate(game, sources);
    return [game, {builder, emsdk, normal: directories[0], paths: [...directories, ...extraDirectories].join('\n')}];
  }))));
  process.exit(0);
}
const {runtimeBuildInputKey, runtimeBuildJobs} = await import('../lib/runtime-build-inputs.mjs');
const {downloadRuntimeInput} = await import('../lib/runtime-candidate-download.mjs');
if (process.argv.length===6 && process.argv[2]==='--cache-key') {
  const [checkout,game,planFile]=process.argv.slice(3);
  console.log(runtimeBuildInputKey(resolve(checkout),game,JSON.parse(await readFile(planFile,'utf8'))));
  process.exit(0);
}

const [checkout, game, directory, emsdk, releasePlan] = process.argv.slice(2);
const root = resolve(checkout);
const {candidate: builder, targets, emsdk: version} = candidate(game, readRuntimeSources(root));
const modes = Object.fromEntries(targets.map(target => [target.variant, target]));
const output = resolve(directory);
const sdk = resolve(emsdk);
const node = process.execPath;
const jobs = runtimeBuildJobs();
console.log(`Runtime ${game} | compiler workers: ${jobs}`);
const launcher = name => resolve(root, 'launcher/scripts', name + '.mjs');
const source = (variant, file) => resolve(root, modes[variant].directory, file);

function run(command, args, extraEnvironment = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, TH_BUILD_JOBS: String(jobs), EMCC_CORES: String(jobs), ...extraEnvironment },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

const product = PRODUCT_GAMES[game];
const variants = product.multiplayerRuntime && product.multiplayerRuntime !== product.runtime ? ['normal', 'multiplayer'] : ['normal'];
const builds = Object.fromEntries(variants.map(variant => [variant, resolve(output, variant)]));
function download(path, {origin = process.env.LAUNCHER_PRODUCTION_ORIGIN, maxBytes = 64 * 1024 * 1024} = {}) {
  const production = new URL(origin);
  if (production.protocol !== 'https:' || production.href !== `${production.origin}/`) {
    throw new Error('LAUNCHER_PRODUCTION_ORIGIN must be an HTTPS origin');
  }
  const temporary = mkdtempSync(resolve(tmpdir(), 'launcher-runtime-fetch-'));
  const received = resolve(temporary, 'payload');
  try {
    return downloadRuntimeInput(new URL(path, production), received, {maxBytes});
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
function verifyBase() {
  const release = JSON.parse(download('release-manifest.json'));
  const { schema, releaseId, ...declared } = release;
  const digest = identity(Buffer.from(JSON.stringify(declared))).sha256;
  if (schema !== 'eagler-touhou/release-manifest/1' || releaseId !== `sha256-${digest}` ||
      releaseId !== process.env.PRODUCTION_BASE_RELEASE_ID) {
    throw new Error('Production changed after the game Runtime was planned');
  }
  return release;
}

const plan = releasePlan ? JSON.parse(await readFile(releasePlan, 'utf8')) : null;
const update = plan?.updates.find(update => update.game === game);
const recipe = update?.recipe;
if (!canBuild({game, recipe})) {
  throw new Error(`${game}: the requested update has no matching CI packaging recipe`);
}
let templates;
const templateFonts = game === 'th08' || game === 'th09' ? ['fonts/cp932.bin', 'fonts/blend.bin']
  : game === 'th10' ? ['fonts/blend.bin', 'fonts/codepages.bin']
  : game === 'th11' || game === 'th15' ? ['fonts/cp932.bin'] : [];
let baselineRelease;
if (recipe || ['th14', 'pc98', 'th02'].includes(builder) || templateFonts.length > 0) {
  const release = verifyBase();
  baselineRelease = release;
  templates = publishedManifest(release, 'runtime-manifest.json');
  if (recipe) {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
    if (plan.head !== revision || plan.baseReleaseId !== release.releaseId ||
        plan.base !== (release.sources.launcher ?? release.sources['eagler-touhou'])?.revision ||
        !update.rebuild || update.resources || update.newGame) {
      throw new Error(`${game}: the Runtime reuse plan does not match the checked-out candidate and production base`);
    }
  }
}

function identity(contents) {
  return {bytes: contents.length, sha256: createHash('sha256').update(contents).digest('hex')};
}

function assertIdentity(contents, expected, path) {
  const actual = identity(contents);
  if (!expected || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
    throw new Error(`${game}: production identity mismatch: ${path}`);
  }
}

function publishedManifest(release, path) {
  const contents = download(path);
  assertIdentity(contents, release.files.find(file => file.path === path), path);
  return JSON.parse(contents);
}

async function copyTemplateFiles(variant, destination, select, requiredCount) {
  const prefix = `runtime/${game}/${variant === 'normal' ? '' : 'multiplayer/'}`;
  const current = templates.groups.find(group => group.root === prefix)?.current;
  if (!/^[a-f0-9]{64}$/.test(current?.generation ?? '')) throw new Error(`${variant}: missing ${game} template`);

  const files = {};
  for (const { path, sha256, bytes } of current.files.filter(item => select(item.path))) {
    if (!/^[\w./-]+$/.test(path) || path.startsWith('/') || path.split('/').some(part => ['.', '..', ''].includes(part))) {
      throw new Error(`Invalid ${game} template path: ${path}`);
    }
    const contents = download(prefix + current.generation + '/' + path);
    assertIdentity(contents, {bytes, sha256}, path);
    const target = resolve(destination, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, contents);
    files[path] = { bytes, sha256 };
  }
  if (requiredCount != null && Object.keys(files).length !== requiredCount) {
    throw new Error(`Missing required files in the ${game} template`);
  }
  return files;
}

if (recipe === 'crash-reporter') {
  const reporterName = 'runtime-crash-reporter.js';
  const reporter = await readFile(resolve(root, 'common/browser', reporterName));
  for (const variant of variants) {
    const build = builds[variant];
    const files = await copyTemplateFiles(variant, build, () => true);
    if (!Object.hasOwn(files, reporterName)) throw new Error(`${variant}: the published ${game} has no crash reporter`);
    await writeFile(resolve(build, reporterName), reporter);
    files[reporterName] = identity(reporter);
    await writeFile(resolve(build, 'runtime-files.json'), JSON.stringify({
      schema: 'eagler-touhou/runtime-directory/1', game, files,
    }));
  }
} else {
  await builders[builder]();
}

async function th02() {
  const port = source('normal', '');
  const native = resolve(output, 'native-core'), upstream = resolve(output, 'th98port');
  const nativeSource = resolve(port, 'native-solo');
  run('pwsh', ['-NoProfile', '-File', resolve(nativeSource, 'bootstrap.ps1'), '-Destination', upstream]);
  const emscripten = resolve(sdk, 'upstream/emscripten');
  run(resolve(emscripten, 'emcmake'), ['cmake', '-S', nativeSource, '-B', native, '-G', 'Ninja',
    '-DCMAKE_BUILD_TYPE=Release', '-DTH98PORT_DIR=' + upstream],
    {PATH: emscripten + ':' + process.env.PATH});
  run('cmake', ['--build', native, '--target', 'soew-full', '--parallel', String(jobs)]);
  run(node, [resolve(port, 'scripts/build-eagler.mjs'), '--native-build=' + native, '--runtime-output=' + builds.normal]);
  await cp(builds.normal, builds.multiplayer, {recursive: true});
}

async function pc98() {
  const port = source('normal', '');
  const site = publishedManifest(baselineRelease, 'site-manifest.json');
  const descriptor = publishedManifest(baselineRelease, site.games[game].package.descriptor);
  const {assets, content} = await preparePc98CandidateInputs({port, game, directory: output, descriptor,
    readRuntime: async name => {
      const prefix = `runtime/${game}/`, current = templates.groups.find(group => group.root === prefix)?.current;
      const item = current?.files.find(file => file.path === name);
      if (!item) throw Error(`${game}: missing published adapter input: ${name}`);
      const bytes = download(prefix + current.generation + '/' + name);
      assertIdentity(bytes, item, name);
      return bytes;
    },
    readResource: async item => {
      const cached = resolve(output, 'verified-inputs', item.sha256);
      if (existsSync(cached)) {
        const bytes = await readFile(cached);
        assertIdentity(bytes, item, item.source);
        return bytes;
      }
      const bytes = download(item.source, {origin: process.env.LAUNCHER_GAME_RESOURCE_ORIGIN || 'https://touhouonline.com/',
        maxBytes: 512 * 1024 * 1024});
      assertIdentity(bytes, item, item.source);
      await mkdir(dirname(cached), {recursive: true});
      await writeFile(cached, bytes);
      return bytes;
    }});
  if (game === 'th03') {
    const native = resolve(output, 'native-core'), ui = resolve(output, 'native-ui');
    const nativeContent = resolve(output, 'native-content'), uiSource = resolve(assets, 'native-th03/PODDUI');
    await cp(uiSource, ui, {recursive:true});
    await cp(resolve(assets, 'native-th03'), nativeContent, {recursive:true, filter: path => !path.startsWith(uiSource)});
    const upstream = resolve(output, 'th98port');
    const revision = '0139181441e9eb895a311da66aa08463ba98ac54';
    if (!existsSync(resolve(upstream, '.git'))) {
      run('git', ['init', upstream]);
      run('git', ['-C', upstream, 'remote', 'add', 'origin', 'https://github.com/christianazinn/th98port.git']);
      run('git', ['-C', upstream, 'fetch', '--depth=1', 'origin', revision]);
      run('git', ['-C', upstream, 'checkout', '--detach', revision]);
    }
    const executable = name => execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name],
      {encoding: 'utf8'}).trim().split(/\r?\n/)[0];
    const {findChromiumExecutable} = await import('../lib/chromium-executable.mjs');
    run(process.platform === 'win32' ? 'pwsh.exe' : 'pwsh', ['-NoProfile', '-File',
      resolve(root, 'tools/ports/th03-native-probe/build-visual.ps1'), '-Source', upstream, '-Emsdk', sdk,
      '-Cmake', executable('cmake'), '-Ninja', executable('ninja'), '-Build', native,
      '-Content', nativeContent, '-Ui', ui, '-Chrome', await findChromiumExecutable(), '-Jobs', String(jobs)]);
    run(node, [resolve(port, 'scripts/build-eagler.mjs'), '--native-build=' + native,
      '--native-content=' + nativeContent, '--native-ui=' + ui, '--output-root=' + output]);
    await cp(resolve(output, 'build-eagler'), builds.normal, {recursive: true});
  } else {
    run(node, [resolve(port, 'scripts/build-eagler.mjs'), '--assets=' + assets, '--output-root=' + output, '--skip-optional-music'],
      {EAGLER_PC98_PMD_TARGET: resolve(output, 'pmd-objects')});
    await cp(resolve(output, 'build-eagler'), builds.normal, {recursive: true});
  }
  await verifyPc98ResourceReuse({port, game, content, directory: output});
  if (builds.multiplayer) await cp(builds.normal, builds.multiplayer, {recursive: true});
}

async function th09() {
  const template = resolve(output, 'normal-template');
  await copyTemplateFiles('normal', template, path => templateFonts.includes(path), templateFonts.length);
  const environment = {TH09_OUTPUT: resolve(output, 'normal-objects'), EAGLER_RUNTIME_OUTPUT: builds.normal,
    TH09_RUNTIME_ASSETS: resolve(template, 'fonts')};
  run(node, [launcher('build-runtime'), '--game=' + game, '--variant=normal', '--emsdk=' + sdk, '--emscripten-version=' + version, '--jobs=' + jobs], environment);
  run(node, [source('normal', 'web/scripts/build-eagler.mjs')], environment);
}

function th05() {
  for (const variant of variants) run(node, [launcher('build-runtime'), '--game=' + game, '--variant=' + variant,
    '--emsdk=' + sdk, '--emscripten-version=' + version, '--jobs=' + jobs], {TH05_OUTPUT: builds[variant]});
}

function cmake() {
  for (const variant of variants) {
    run(node, [launcher('build-runtime'), '--game=' + game, '--variant=' + variant,
      '--emsdk=' + sdk, '--emscripten-version=' + version, '--jobs=' + jobs, '--build-directory=' + builds[variant],
      '--thcrap=on', ...(variant === 'normal' ? ['--thprac=on',
        '--runtime-extension=' + source('normal', 'portable/AttachReallyportable.cmake')] : [])]);
  }
}

function th12() {
  for (const variant of variants) run(node, [launcher('build-runtime'), '--game=' + game, '--variant=' + variant,
    '--emsdk=' + sdk, '--emscripten-version=' + version, '--jobs=' + jobs],
    {TH12_SDL_BUILD_DIRECTORY: resolve(output, variant + '-objects'), EAGLER_RUNTIME_OUTPUT: builds[variant]});
}

function th128() {
  const base = modes.multiplayer.definition.baseRuntime;
  const core = resolve(output, 'core');
  const environment = {EMSDK: sdk, TH128_BROWSER_ONLY: '1', TH128_CORE_OUTPUT: core, TH128_EMXX: resolve(sdk, 'upstream/emscripten/em++')};
  run(node, [source('normal', 'tools/build-runtime.mjs')], environment);
  run(node, [source('normal', 'tools/build-runtime.mjs'), '--wasm-eh'], environment);
  run(node, [source('normal', 'tools/package-launcher-runtime.mjs'), '--assets=' + core, '--output=' + builds.normal],
    environment);
  run(node, [source('multiplayer', 'tools/package-launcher-runtime.mjs'), '--assets=' + builds[base], '--output=' + builds.multiplayer],
    environment);
}

async function th14() {
  for (const variant of variants) {
    const template = resolve(output, `${variant}-template`);
    const files = await copyTemplateFiles(variant, template, () => true);
    await writeFile(resolve(template, 'runtime-files.json'), JSON.stringify({
      schema: 'eagler-touhou/runtime-directory/1', game, files,
    }));
    const core = resolve(output, variant + '-core');
    const compile = ['python3', [source(variant, 'tools/th14-build-gles.py'), '--common', resolve(root, 'common'),
      '--emsdk', sdk, '--jobs', String(jobs)]];
    run(compile[0], [...compile[1], '--out', core]);
    run(node, [launcher('assemble-th14-runtime'), '--template=' + template, '--core-build=' + core,
      '--output=' + builds[variant]]);
  }
}

function installPortDependencies() {
  const args = ['ci', '--ignore-scripts', '--prefix', source('normal', '')];
  // The Windows Node installer supplies npm.cmd and the CLI next to node.exe.
  // Keep paths as separate arguments, including checkouts with spaces.
  const cli = resolve(dirname(node), 'node_modules/npm/bin/npm-cli.js');
  if (process.platform === 'win32' && existsSync(cli)) run(node, [cli, ...args]);
  else run('npm', args);
}

function thsss() {
  installPortDependencies();
  const publish = resolve(output, 'dotnet-publish');
  run(node, [source('normal', 'scripts/build-eagler.mjs')],
    {THSSS_PUBLISH_DIR: publish, EAGLER_RUNTIME_OUTPUT: builds.normal, EAGLER_THSSS_SKIP_ASSETS: '1'});
}

async function th143() {
  if (!existsSync(source('normal', 'node_modules/@wasm-audio-decoders/ogg-vorbis/package.json'))) {
    installPortDependencies();
  }
  run(node, [launcher('build-runtime'), '--game=' + game, '--variant=normal', '--emsdk=' + sdk, '--jobs=' + jobs]);
  await cp(source('normal', 'web'), builds.normal, {recursive: true, filter: path => !path.endsWith('.d.mts')});
}

function th19() {
  const nativeBuild = resolve(output, 'objects');
  run(node, [launcher('build-runtime'), '--game=' + game, '--variant=normal', '--emsdk=' + sdk,
    '--emscripten-version=' + version, '--jobs=' + jobs], {TH19_BUILD_DIR: nativeBuild, TH19_OUTPUT_DIR: builds.normal});
  run(node, [source('multiplayer', 'portable/package-eagler.mjs'), '--multiplayer'],
    {TH19_BUILD_DIR: nativeBuild, TH19_PACKAGE_DIR: builds.multiplayer});
}

async function portable() {
  for (const variant of variants) {
    const objects = resolve(output, variant + '-objects');
    const environment = {
      [`TH${game.slice(2)}_OUTPUT`]: objects,
      EAGLER_RUNTIME_BUILD_DIR: objects,
      EAGLER_RUNTIME_OUTPUT: builds[variant],
    };
    run(node, [launcher('build-runtime'), '--game=' + game, '--variant=' + variant, '--emsdk=' + sdk,
      '--emscripten-version=' + version, '--jobs=' + jobs], environment);
    if (game !== 'th13') {
      const packageArgs = [source(variant, 'portable/package-eagler.mjs')];
      if (variant === 'multiplayer') packageArgs.push('--multiplayer');
      if (templateFonts.length > 0) {
        const template = resolve(output, `${variant}-template`);
        await copyTemplateFiles(variant, template, path => templateFonts.includes(path), templateFonts.length);
        environment.EAGLER_FONT_ROOT = resolve(template, 'fonts');
      }
      run(node, packageArgs, environment);
    }
  }
}

if (templates) verifyBase();
const releaseOutput = resolve(output, 'release');
const packageArgs = [launcher('package-runtime-release'), '--games=' + game,
  `--${game}-build=${builds.normal}`, '--output=' + releaseOutput];
if (builds.multiplayer) packageArgs.push(`--${game}-multiplayer-build=${builds.multiplayer}`);
run(node, packageArgs);
if (plan) await writeFile(resolve(output,'build-origin.json'),JSON.stringify({
  key:runtimeBuildInputKey(root,game,plan),revision:plan.head,builtAt:new Date().toISOString(),
},null,2)+'\n');
