/** Actual hosted -> external commands with synthetic Runtime/DATA only.
 * Proves publication ownership/integrity; no browser or gameplay claim. */
import assert from 'node:assert/strict';
import { test, describe, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nodeHostExecutable } from '../../lib/node-runtime.mjs';
import { verifyReleaseManifest, writeReleaseManifest } from '../../lib/release-manifest.mjs';
import { readReactFrontendArtifact } from '../../lib/react-frontend-artifact.mjs';
import { writeRuntimeGeneration } from '../../lib/runtime-generations.mjs';
import { verifyRuntimeRelease } from '../../lib/runtime-release.mjs';
import { writeSyntheticRuntimeRelease } from '../support/runtime-release-fixture.mjs';
import { programFunctions, wasmFixture } from '../../../tests/runtime/sdl-program-fixture.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const execute = promisify(execFile);
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const environment = { ...process.env };
for (const key of [
  'EAGLER_FRONTEND',
  'EAGLER_REACT_BUILD_DIRECTORY',
  'EAGLER_REACT_MOUNT_PATH',
  'EAGLER_REACT_APP_SHELL',
  'EAGLER_REACT_APP_SHELL_ORIGIN',
])
  delete environment[key];
environment.EAGLER_REACT_APP_SHELL = 'disabled';
const command = (args, env = {}) =>
  execute(process.execPath, args, { cwd: project, env: { ...environment, ...env }, maxBuffer: 16 * 1024 * 1024 });
async function hashes(root, directory = root, result = {}) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await hashes(root, path, result);
    else
      result[path.slice(root.length + 1).replaceAll('\\', '/')] = entry.isSymbolicLink()
        ? `symlink:${await readlink(path)}`
        : createHash('sha256')
            .update(await readFile(path))
            .digest('hex');
  }
  return result;
}

test('external source/output ownership rejects ancestors, descendants and existing parent aliases before writes', async () => {
  const work = await mkdtemp(resolve(tmpdir(), 'external-path-ownership-'));
  try {
    const source = resolve(work, 'hosted'),
      child = resolve(source, 'existing-output'),
      alias = resolve(work, 'source-alias');
    await mkdir(child, { recursive: true });
    await writeFile(resolve(work, 'owner'), 'preserve ancestor');
    await writeFile(resolve(source, 'owner'), 'preserve source');
    await writeFile(resolve(child, 'owner'), 'preserve descendant');
    await symlink(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const before = await hashes(work);
    for (const [input, output] of [
      [source, work],
      [source, child],
      [source, resolve(source, 'new/child')],
      [source, resolve(alias, 'new/child')],
      [alias, work],
    ]) {
      await assert.rejects(
        command([
          'scripts/package-external-site.mjs',
          `--source=${input}`,
          `--output=${output}`,
          `--runtime-release=${resolve(work, 'not-required')}`,
          '--profile=web-validation-external-frontend',
        ]),
        /directories must not overlap/,
      );
      assert.deepEqual(await hashes(work), before);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

describe('external conversion preserves the verified source frontend rather than caller selection', () => {
  let context = {};
  beforeAll(async () => {
    const cache = resolve(project, '.cache/tests');
    await mkdir(cache, { recursive: true });
    const work = await mkdtemp(resolve(cache, 'external-frontend-'));
    context.work = work;
    const plainBuild = resolve(work, 'plain-build'),
      isolatedBuild = resolve(work, 'isolated-build');
    await command(['node_modules/@react-router/dev/bin.cjs', 'build'], { EAGLER_REACT_BUILD_DIRECTORY: plainBuild });
    await command(['node_modules/@react-router/dev/bin.cjs', 'build'], {
      EAGLER_REACT_BUILD_DIRECTORY: isolatedBuild,
      EAGLER_REACT_MOUNT_PATH: '/review/',
      EAGLER_REACT_APP_SHELL: 'isolated',
      EAGLER_REACT_APP_SHELL_ORIGIN: 'https://review.invalid',
    });
    const runtime = resolve(work, 'runtime');
    await writeSyntheticRuntimeRelease(runtime);
    const assets = resolve(work, 'assets'),
      artwork = resolve(work, 'empty-artwork');
    await mkdir(assets);
    await mkdir(artwork);
    for (const name of ['th08.dat', 'thsss.dat']) await writeFile(resolve(assets, name), 'bounded synthetic retail DATA');
    for (const name of ['msgothic.ttc', 'unifont.otf']) await writeFile(resolve(assets, name), 'synthetic font');
    const features = resolve(work, 'features.json');
    await writeFile(
      features,
      JSON.stringify({
        schema: 'eagler-touhou/server-features/1',
        resourceMode: 'hosted',
        games: {
          thsss: { thprac: false },
          th08: { languages: ['ja'], thprac: false },
          th128: { thprac: false },
          th143: { thprac: false },
        },
      }),
    );
    const hosted = {};
    for (const [kind, build, site] of [
      ['default', plainBuild, null],
      ['plain', plainBuild, null],
      ['isolated', isolatedBuild, 'https://review.invalid/review/'],
    ]) {
      const output = (hosted[kind] = resolve(work, `hosted-${kind}`));
      await command(
        [
          'scripts/package-server.mjs',
          `--output=${output}`,
          `--runtime-release=${runtime}`,
          `--feature-config=${features}`,
          '--profile=web-validation-external-frontend',
          '--games=thsss,th08,th128,th143',
          '--music=midi',
          `--artwork-dir=${artwork}`,
          `--th08-assets=${assets}`,
          `--thsss-assets=${assets}`,
          `--font=${resolve(assets, 'unifont.otf')}`,
          `--vanilla-font=${resolve(assets, 'msgothic.ttc')}`,
          ...(site ? [`--site-url=${site}`] : []),
        ],
        { EAGLER_REACT_BUILD_DIRECTORY: build, ...(kind === 'plain' ? { EAGLER_FRONTEND: 'react' } : {}) },
      );
    }
    const recoveryBuild = resolve(work, 'recovery-build');
    await rename(plainBuild, recoveryBuild);
    await rm(isolatedBuild, { recursive: true });
    const hostedBytes = new Map(
      await Promise.all(Object.values(hosted).map(async (path) => [path, await hashes(path)])),
    );
    const convert = (source, output, env = {}, extra = [], runtimeInput = runtime) =>
      command(
        [
          'scripts/package-external-site.mjs',
          `--source=${source}`,
          `--output=${output}`,
          `--runtime-release=${runtimeInput}`,
          '--profile=web-validation-external-frontend',
          ...extra,
        ],
        env,
      );
    const verify = (directory) =>
      command(['scripts/verify-server-build.mjs', directory], { EAGLER_FRONTEND: 'invalid-caller-selection' });
    context = {
      cache,
      work,
      recoveryBuild,
      isolatedBuild,
      runtime,
      assets,
      artwork,
      features,
      hosted,
      hostedBytes,
      convert,
      verify,
    };
  });
  afterAll(async () => {
    if (context.work) {
      const { work } = context;
      await rm(work, { recursive: true, force: true });
    }
  });
  test('React source remains React with unset selection and unavailable checkout artifact', async () => {
    const { work, hosted, convert, verify } = context;

    const output = resolve(work, 'external-plain');
    await convert(hosted.plain, output, { EAGLER_REACT_BUILD_DIRECTORY: resolve(work, 'missing') });
    await verify(output);
    const source = await json(resolve(hosted.plain, 'deployment.json')),
      target = await json(resolve(output, 'deployment.json'));
    assert.equal(target.frontend?.kind, 'react');
    assert.equal(target.appShell, null);
    assert.deepEqual(target.frontend, source.frontend);
    assert.ok(
      target.files.every(
        (file) =>
          file.path !== 'app.js' && !file.path.startsWith('assets/launcher/') && !file.path.startsWith('.vite/'),
      ),
    );
    const artifact = await readReactFrontendArtifact({
      directory: output,
      metadata: target.frontend.validationMetadata,
    });
    for (const path of artifact.packageFiles)
      assert.deepEqual(await readFile(resolve(output, path)), await readFile(resolve(hosted.plain, path)), path);
    assert.deepEqual(await hashes(resolve(output, 'runtime')), await hashes(resolve(hosted.plain, 'runtime')));
    assert.equal((await verifyReleaseManifest(output)).parameters.runtimeBuildProvenance, 'verified-runtime-release');
    assert.ok(target.files.every((file) => !/^(?:games|shared)\//.test(file.path)));
    const { games } = await json(resolve(output, 'site-manifest.json'));
    assert.deepEqual(Object.keys((await json(resolve(output, 'release-catalog.json'))).games), ['thsss', 'th08']);
    for (const [game, language] of [['th128', 'lang_zh-hans'], ['th143', 'ja']]) {
      assert.deepEqual(games[game].languageOptions.map((option) => option.id), [language]);
      assert.equal(games[game].package, undefined);
    }
  });
  test('recovery keeps local languages without requiring downloadable packages for imported games', async () => {
    const { work, hosted, runtime, recoveryBuild } = context;
    const output = resolve(work, 'recovered');
    await command(
      [
        'tools/maintainer/recover-external-site.mjs',
        `--source=${hosted.plain}`,
        `--output=${output}`,
        `--runtime-release=${runtime}`,
        '--profile=web-validation-external-frontend',
      ],
      { EAGLER_REACT_BUILD_DIRECTORY: recoveryBuild },
    );
    const source = await json(resolve(hosted.plain, 'site-manifest.json'));
    const target = await json(resolve(output, 'site-manifest.json'));
    assert.equal(target.shared.resourceMode, 'external');
    assert.deepEqual(target.games, source.games);
    assert.deepEqual(Object.keys((await json(resolve(output, 'release-catalog.json'))).games), ['thsss', 'th08']);
  });
  test('failed final moves preserve the active site and permit retry', async () => {
    const { work, hosted, runtime, recoveryBuild, features, artwork } = context;
    const fault = resolve(work, 'interrupt-rename.mjs');
    // Intercept only the first attempt to install the candidate in this subprocess.
    await writeFile(fault, `
      import fs from 'node:fs/promises';
      import { syncBuiltinESMExports } from 'node:module';
      const rename = fs.rename;
      let interrupted = false;
      fs.rename = async (from, to) => {
        if (!interrupted && to === process.env.ACTIVE_SITE) {
          interrupted = true;
          throw Object.assign(Error('interrupted final move'), { code: 'EACCES' });
        }
        return rename(from, to);
      };
      syncBuiltinESMExports();
    `);
    for (const mode of ['external', 'import']) {
      const output = resolve(work, 'current-' + mode);
      await mkdir(output);
      await writeFile(resolve(output, 'sentinel'), 'keep');
      const args = [
        ...(mode === 'external'
          ? ['scripts/package-external-site.mjs', `--source=${hosted.plain}`]
          : [
              'scripts/package-server.mjs',
              '--no-download',
              `--site-manifest=${resolve(hosted.plain, 'site-manifest.json')}`,
              `--feature-config=${features}`,
              `--artwork-dir=${artwork}`,
            ]),
        `--output=${output}`,
        `--runtime-release=${runtime}`,
        '--games=thsss,th08,th128,th143',
        '--profile=web-validation-external-frontend',
      ];
      const env = { ...environment, EAGLER_REACT_BUILD_DIRECTORY: recoveryBuild, ACTIVE_SITE: output };
      const run = (options) => execute(nodeHostExecutable(), [...options, ...args], { cwd: project, env });
      await assert.rejects(run(['--import', pathToFileURL(fault).href]), /interrupted final move/);
      assert.deepEqual(await readdir(output), ['sentinel']);
      assert.equal(await readFile(resolve(output, 'sentinel'), 'utf8'), 'keep');
      await run([]);
      assert.equal((await json(resolve(output, 'site-manifest.json'))).shared.resourceMode, mode);
      await verifyReleaseManifest(output, { exactFiles: true });
    }
  });
  test('isolated source preserves exact origin, mount and rebuilt Runtime-bound worker', async () => {
    const { work, hosted, convert, verify } = context;

    const output = resolve(work, 'external-isolated');
    await convert(hosted.isolated, output, {
      EAGLER_FRONTEND: 'main',
      EAGLER_REACT_BUILD_DIRECTORY: resolve(work, 'missing'),
    });
    await verify(output);
    const source = await json(resolve(hosted.isolated, 'deployment.json')),
      target = await json(resolve(output, 'deployment.json'));
    assert.equal(target.frontend?.kind, 'react');
    assert.equal(target.siteUrl, 'https://review.invalid/review/');
    assert.deepEqual(target.frontend, source.frontend);
    assert.ok(target.appShell.buildId);
    assert.equal(
      target.appShell.runtimeManifest.sha256,
      createHash('sha256')
        .update(await readFile(resolve(output, 'runtime-manifest.json')))
        .digest('hex'),
    );
    assert.deepEqual(await hashes(resolve(output, 'runtime')), await hashes(resolve(hosted.isolated, 'runtime')));
  });
  test('default source keeps its verified React bytes when caller artifact is unavailable', async () => {
    const { work, hosted, convert, verify } = context;

    const output = resolve(work, 'external-default');
    await convert(hosted.default, output, {
      EAGLER_FRONTEND: 'react',
      EAGLER_REACT_BUILD_DIRECTORY: resolve(work, 'missing'),
    });
    await verify(output);
    const deployment = await json(resolve(output, 'deployment.json'));
    assert.equal(deployment.frontend.kind, 'react');
    assert.ok(!deployment.files.some((file) => file.path === 'app.js'));
  });
  test('unsupported isolated relocation fails before replacing existing output', async () => {
    const { work, hosted, convert } = context;

    const output = resolve(work, 'preserved');
    await mkdir(output);
    await writeFile(resolve(output, 'sentinel'), 'keep');
    for (const url of ['https://different.invalid/review/', 'https://review.invalid/']) {
      await assert.rejects(
        convert(hosted.isolated, output, {}, [`--site-url=${url}`]),
        /React.*(?:origin|mount|relocation)/,
      );
      assert.deepEqual(await readdir(output), ['sentinel']);
    }
  });
  test('missing frontend bytes or isolated origin cannot fall back to main or replace output', async () => {
    const { work, hosted, convert } = context;

    const output = resolve(work, 'preserved-invalid');
    await mkdir(output);
    await writeFile(resolve(output, 'sentinel'), 'keep');
    const broken = resolve(work, 'broken');
    await cp(hosted.plain, broken, { recursive: true });
    const deployment = await json(resolve(broken, 'deployment.json'));
    await rm(resolve(broken, deployment.files.find((file) => /^assets\/root-.+\.js$/.test(file.path)).path));
    await assert.rejects(convert(broken, output), /ENOENT|release file mismatch/);
    const noOrigin = resolve(work, 'missing-origin');
    await cp(hosted.isolated, noOrigin, { recursive: true });
    const noOriginDeployment = await json(resolve(noOrigin, 'deployment.json'));
    delete noOriginDeployment.siteUrl;
    await writeFile(resolve(noOrigin, 'deployment.json'), JSON.stringify(noOriginDeployment));
    await writeReleaseManifest(noOrigin, await json(resolve(noOrigin, 'release-manifest.json')));
    await assert.rejects(convert(noOrigin, output), /exact isolated origin and mount/);
    assert.deepEqual(await readdir(output), ['sentinel']);
    assert.equal(await readFile(resolve(output, 'sentinel'), 'utf8'), 'keep');
  });
  test('a valid but different Runtime Release cannot replace the hosted Runtime identity', async () => {
    const { work, runtime, hosted, convert } = context;

    const different = resolve(work, 'different-runtime');
    await cp(runtime, different, { recursive: true });
    const manifest = await json(resolve(different, 'runtime-release.json')),
      entry = manifest.games.th08.runtime;
    const original = resolve(different, entry.root),
      wasm = Object.keys(entry.files).find((name) => name.endsWith('.wasm'));
    // The alternate program must pass the same executable checks as the
    // original before the two valid generations can be compared.
    const alternate = wasmFixture(programFunctions('th08', 'normal'), 'second normal build');
    const program = await json(resolve(original, 'manifest.json'));
    program.execution.sha256 = createHash('sha256').update(alternate).digest('hex');
    assert.notEqual(program.execution.sha256, entry.files[wasm].sha256);
    await writeFile(resolve(original, wasm), alternate);
    await writeFile(resolve(original, 'manifest.json'), JSON.stringify(program));
    const generation = await writeRuntimeGeneration({
      site: different,
      root: 'runtime/th08/',
      source: original,
      entry: 'th08.html',
      names: Object.keys(entry.files),
    });
    assert.notEqual(generation.generation, entry.generation);
    await rm(original, { recursive: true });
    manifest.games.th08.runtime = {
      root: `runtime/th08/${generation.generation}`,
      generation: generation.generation,
      files: Object.fromEntries(generation.files.map(({ path, ...identity }) => [path, identity])),
    };
    await writeFile(resolve(different, 'runtime-release.json'), JSON.stringify(manifest));
    await verifyRuntimeRelease(different);
    const output = resolve(work, 'preserved-runtime');
    await mkdir(output);
    await writeFile(resolve(output, 'sentinel'), 'keep');
    await assert.rejects(
      convert(hosted.plain, output, {}, [], different),
      /external Runtime (?:file set|identity) does not match/,
    );
    assert.deepEqual(await readdir(output), ['sentinel']);
  });
  test('converted inputs stay immutable and failed candidates are removed', async () => {
    const { work, hostedBytes } = context;
    for (const [path, before] of hostedBytes)
      assert.deepEqual(await hashes(path), before, 'hosted source must stay immutable');
    assert.equal(
      (await readdir(work)).some((path) => /\.external-[a-f0-9-]+$/.test(path)),
      false,
      'failed candidates must be cleaned up',
    );
  });
});
