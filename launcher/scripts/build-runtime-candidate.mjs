import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';

const supported = ['th06', 'th07', 'th075', 'th08', 'th10', 'th11', 'th12', 'th128', 'th13', 'th14', 'th15', 'th16', 'th19'];
const reuseRecipes = new Map([['th06', 'shell'], ['th07', 'shell'], ['th10', 'published-copy'], ['th12', 'crash-reporter']]);
if (process.argv.length === 3 && process.argv[2] === '--list') {
  console.log(JSON.stringify(supported));
  process.exit(0);
}
if (process.argv.length === 4 && process.argv[2] === '--missing') {
  const {updates} = JSON.parse(await readFile(process.argv[3], 'utf8'));
  console.log(JSON.stringify(updates.filter(({game, recipe}) => !supported.includes(game) ||
    recipe !== reuseRecipes.get(game)).map(({game}) => game)));
  process.exit(0);
}

const [checkout, game, directory, emsdk, releasePlan] = process.argv.slice(2);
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
function download(path) {
  const production = new URL(process.env.LAUNCHER_PRODUCTION_ORIGIN);
  if (production.protocol !== 'https:' || production.href !== `${production.origin}/`) {
    throw new Error('LAUNCHER_PRODUCTION_ORIGIN must be an HTTPS origin');
  }
  const temporary = mkdtempSync(resolve(tmpdir(), 'runtime-template-'));
  const destination = resolve(temporary, 'content');
  try {
    // curl can discard a partial output file before retrying; stdout cannot rewind.
    execFileSync('curl', ['-fsSL', '--compressed', '--proto-redir', '=https', '--retry', '2',
      '--retry-all-errors', '--connect-timeout', '10', '--max-time', '120', '--output', destination,
      new URL(path, production).href]);
    if (statSync(destination).size > 64 * 1024 * 1024) throw new Error('Runtime template exceeds 64 MiB');
    return readFileSync(destination);
  } finally {
    rmSync(temporary, {recursive: true, force: true});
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
if (recipe !== reuseRecipes.get(game)) {
  throw new Error(`${game}: the requested update has no matching CI packaging recipe`);
}
let templates;
let baselineGame;
const templateFonts = game === 'th08' ? ['fonts/cp932.bin', 'fonts/blend.bin']
  : game === 'th11' || game === 'th15' ? ['fonts/cp932.bin'] : [];
if (recipe || game === 'th14' || templateFonts.length > 0) {
  const release = verifyBase();
  templates = publishedManifest(release, 'runtime-manifest.json');
  if (recipe) {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
    if (plan.head !== revision || plan.baseReleaseId !== release.releaseId ||
        plan.base !== (release.sources.launcher ?? release.sources['eagler-touhou'])?.revision ||
        !update.rebuild || update.resources || update.newGame) {
      throw new Error(`${game}: the Runtime reuse plan does not match the checked-out candidate and production base`);
    }
    if (recipe === 'shell') {
      // The site view can include region-specific resource policy. Only read
      // feature metadata after matching its entries to the verified Runtime.
      baselineGame = JSON.parse(download('site-manifest.json')).games?.[game];
      if (!baselineGame?.features || !Array.isArray(baselineGame.languageOptions)) {
        throw new Error(`${game}: missing published Runtime features`);
      }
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
  if (baselineGame) {
    const entry = baselineGame[variant === 'normal' ? 'runtime' : 'multiplayerRuntime'];
    if (entry?.split('?')[0] !== `${prefix}${current.generation}/${current.entry}`) {
      throw new Error(`${variant}: the published ${game} Runtime entry does not match its template`);
    }
  }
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

if (recipe === 'shell') {
  const token = '{{{ SCRIPT }}}';
  const template = await readFile(source('normal', 'resources/shell.html'), 'utf8');
  const [before, after, extra] = template.split(token);
  if (after === undefined || extra !== undefined || !before.endsWith('<template id="eagler-runtime-script-template">') ||
      !after.startsWith('</template>')) throw new Error(`${game}: expected a single Emscripten script template`);
  for (const variant of variants) {
    const entry = resolve(builds[variant], `${game}.html`);
    await copyTemplateFiles(variant, builds[variant], name => [`${game}.html`, `${game}.js`, `${game}.wasm`].includes(name), 3);
    const oldShell = await readFile(entry, 'utf8');
    const loader = oldShell.match(/<template id=(["']?)eagler-runtime-script-template\1>(<script[^<>]*><\/script>)<\/template>/)?.[2];
    if (!loader || (!loader.includes(`src=${game}.js>`) && !loader.includes(`src="${game}.js"`))) {
      throw new Error(`${variant}: the published ${game} shell has an unexpected program loader`);
    }
    await writeFile(entry, before + loader + after);
  }
} else if (recipe === 'crash-reporter' || recipe === 'published-copy') {
  const reporterName = 'runtime-crash-reporter.js';
  const reporter = recipe === 'crash-reporter' ? await readFile(resolve(root, 'common/browser', reporterName)) : null;
  for (const variant of variants) {
    const build = builds[variant];
    const files = await copyTemplateFiles(variant, build, () => true);
    if (reporter) {
      if (!Object.hasOwn(files, reporterName)) throw new Error(`${variant}: the published ${game} has no crash reporter`);
      await writeFile(resolve(build, reporterName), reporter);
      files[reporterName] = identity(reporter);
    }
    await writeFile(resolve(build, 'runtime-files.json'), JSON.stringify({
      schema: 'eagler-touhou/runtime-directory/1', game, files,
    }));
  }
} else if (game === 'th128') {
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
const releaseOutput = resolve(output, 'release');
const packageArgs = [launcher('package-runtime-release'), '--games=' + game,
  `--${game}-build=${builds.normal}`, '--output=' + releaseOutput];
if (builds.multiplayer) packageArgs.push(`--${game}-multiplayer-build=${builds.multiplayer}`);
run(node, packageArgs);
if (recipe === 'published-copy') {
  const release = JSON.parse(await readFile(resolve(releaseOutput, 'runtime-release.json'), 'utf8'));
  for (const [suffix, field] of [['', 'runtime'], ['multiplayer/', 'multiplayerRuntime']]) {
    const expected = templates.groups.find(group => group.root === `runtime/${game}/${suffix}`).current.generation;
    if (release.games[game][field].generation !== expected) throw new Error(`${game}: published Runtime generation changed`);
  }
}
if (recipe === 'shell') {
  // The unchanged programs keep the features attested by the published build.
  const path = resolve(releaseOutput, 'runtime-release.json');
  const release = JSON.parse(await readFile(path, 'utf8'));
  release.games[game].features = {
    thprac: baselineGame.features.thprac === true,
    languages: baselineGame.languageOptions.some(option => option.pack != null),
    focusHitbox: baselineGame.features.focusHitbox === true,
  };
  await writeFile(path, `${JSON.stringify(release, null, 2)}\n`);
  const { verifyRuntimeRelease } = await import('../lib/runtime-release.mjs');
  await verifyRuntimeRelease(releaseOutput, {requiredGames: [game]});
}
