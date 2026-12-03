import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const supported = ['th075', 'th08', 'th11', 'th128', 'th13', 'th14', 'th15', 'th16', 'th19'];
if (process.argv.length === 3 && process.argv[2] === '--list') {
  console.log(JSON.stringify(supported));
  process.exit(0);
}

const [checkout, game, directory, emsdk] = process.argv.slice(2);
if (!supported.includes(game)) throw new Error(`A verified CI packaging recipe is required for ${game}`);
const root = resolve(checkout);
const output = resolve(directory);
const sdk = resolve(emsdk);
const node = process.execPath;
const launcher = name => resolve(root, 'launcher/scripts', name + '.mjs');
const source = (variant, file) => resolve(root, 'ports', game + (variant === 'multiplayer' ? '-mp' : ''), file);

function run(command, args, extraEnvironment = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnvironment },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

const variants = game === 'th16' ? ['normal'] : ['normal', 'multiplayer'];
const builds = Object.fromEntries(variants.map(variant => [variant, resolve(output, variant)]));
const production = new URL('https://touhouonline.com/');
const download = path => execFileSync('curl', ['-fsSL', '--proto-redir', '=https', '--retry', '2',
  '--retry-all-errors', '--connect-timeout', '10', '--max-time', '45', new URL(path, production).href], {
  maxBuffer: 64 * 1024 * 1024,
});
function verifyBase() {
  if (JSON.parse(download('release-manifest.json')).releaseId !== process.env.PRODUCTION_BASE_RELEASE_ID) {
    throw new Error('Production changed after the game Runtime was planned');
  }
}

let templates;
const templateFonts = game === 'th08' ? ['fonts/cp932.bin', 'fonts/blend.bin']
  : game === 'th11' || game === 'th15' ? ['fonts/cp932.bin'] : [];
if (game === 'th14' || templateFonts.length > 0) {
  verifyBase();
  templates = JSON.parse(download('runtime-manifest.json'));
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
    if (contents.length !== bytes || createHash('sha256').update(contents).digest('hex') !== sha256) {
      throw new Error(`${game} template identity mismatch: ${path}`);
    }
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

if (game === 'th128') {
  const core = resolve(output, 'core');
  const environment = {EMSDK: sdk, TH128_BROWSER_ONLY: '1', TH128_CORE_OUTPUT: core, TH128_EMXX: resolve(sdk, 'upstream/emscripten/em++')};
  run(node, [source('normal', 'tools/build-runtime.mjs')], environment);
  run(node, [source('normal', 'tools/package-launcher-runtime.mjs'), '--assets=' + core, '--output=' + builds.normal],
    environment);
  run(node, [source('multiplayer', 'tools/package-launcher-runtime.mjs'), '--assets=' + builds.normal, '--output=' + builds.multiplayer],
    environment);
} else if (game === 'th14') {
  for (const variant of variants) {
    const template = resolve(output, `${variant}-template`);
    const files = await copyTemplateFiles(variant, template, () => true);
    await writeFile(resolve(template, 'runtime-files.json'), JSON.stringify({
      schema: 'eagler-touhou/runtime-directory/1', game, files,
    }));
    const pthread = resolve(output, variant + '-pthread');
    const single = resolve(output, variant + '-single');
    const compile = ['python3', [source(variant, 'tools/th14-build-gles.py'), '--common', resolve(root, 'common'),
      '--emsdk', sdk, '--jobs', '2']];
    run(compile[0], [...compile[1], '--out', pthread]);
    run(compile[0], [...compile[1], '--single-threaded', '--out', single]);
    run(node, [launcher('assemble-th14-runtime'), '--template=' + template, '--core-build=' + pthread,
      '--single-core=' + single, '--output=' + builds[variant]]);
  }
} else if (game === 'th19') {
  const nativeBuild = resolve(output, 'objects');
  run(node, [launcher('build-runtime'), '--game=th19', '--variant=normal', '--emsdk=' + sdk,
    '--emscripten-version=6.0.9', '--jobs=1'], {TH19_BUILD_DIR: nativeBuild, TH19_OUTPUT_DIR: builds.normal});
  run(node, [source('normal', 'portable/package-eagler.mjs'), '--multiplayer'],
    {TH19_BUILD_DIR: nativeBuild, TH19_PACKAGE_DIR: builds.multiplayer});
} else {
  for (const variant of variants) {
    const environment = {
      [`TH${game.slice(2)}_OUTPUT`]: resolve(output, variant + '-objects'),
      EAGLER_RUNTIME_OUTPUT: builds[variant],
    };
    run(node, [launcher('build-runtime'), '--game=' + game, '--variant=' + variant, '--emsdk=' + sdk,
      '--emscripten-version=6.0.9', '--jobs=1'], environment);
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
const packageArgs = [launcher('package-runtime-release'), '--games=' + game,
  `--${game}-build=${builds.normal}`, '--output=' + resolve(output, 'release')];
if (builds.multiplayer) packageArgs.push(`--${game}-multiplayer-build=${builds.multiplayer}`);
run(node, packageArgs);
