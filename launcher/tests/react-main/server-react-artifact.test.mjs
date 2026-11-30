/** Real Node package/verification entrypoints with synthetic Runtime/DATA only.
 * This is structural publication evidence, never browser or gameplay parity. */
import assert from 'node:assert/strict';
import { test, describe, beforeAll, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT_GAMES } from '../../lib/contracts/product-catalog.mjs';
import { createPublicationHostSeed } from '../../lib/publication-host-seed.mjs';
import { writeReleaseManifest, verifyReleaseManifest } from '../../lib/release-manifest.mjs';
import { verifyRuntimePublication } from '../../lib/runtime-generations.mjs';
import { readReactFrontendArtifact } from '../../lib/react-frontend-artifact.mjs';
import { writeSyntheticRuntimeRelease } from '../support/runtime-release-fixture.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const validationGames = ['th06', 'th07', 'th08', 'th10'];
const execute = promisify(execFile);
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const cleanEnvironment = { ...process.env };
for (const key of [
  'EAGLER_FRONTEND',
  'EAGLER_REACT_BUILD_DIRECTORY',
  'EAGLER_REACT_MOUNT_PATH',
  'EAGLER_REACT_APP_SHELL',
  'EAGLER_REACT_APP_SHELL_ORIGIN',
])
  delete cleanEnvironment[key];
cleanEnvironment.EAGLER_REACT_APP_SHELL = 'disabled';
const command = (args, environment = {}) =>
  execute(process.execPath, args, {
    cwd: project,
    env: { ...cleanEnvironment, ...environment },
    maxBuffer: 16 * 1024 * 1024,
  });

async function fileHashes(root, directory = root, files = {}) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await fileHashes(root, path, files);
    else
      files[path.slice(root.length + 1).replaceAll('\\', '/')] = createHash('sha256')
        .update(await readFile(path))
        .digest('hex');
  }
  return files;
}

async function resign(directory, change) {
  const deployment = await json(resolve(directory, 'deployment.json'));
  const release = await json(resolve(directory, 'release-manifest.json'));
  await change(deployment, release);
  for (const item of deployment.files) {
    const bytes = await readFile(resolve(directory, item.path));
    item.bytes = bytes.length;
    item.sha256 = createHash('sha256').update(bytes).digest('hex');
  }
  await writeFile(resolve(directory, 'deployment.json'), JSON.stringify(deployment));
  await writeReleaseManifest(directory, release);
}

describe('opt-in React artifacts use the actual server packager and generic verifier', () => {
  let context = {};
  beforeAll(async () => {
    const cache = resolve(project, '.cache/tests');
    await mkdir(cache, { recursive: true });
    const temporary = await mkdtemp(resolve(cache, 'eagler-react-server-'));
    context = { cache, temporary };
    const defaultBuild = resolve(temporary, 'default-build'),
      isolatedBuild = resolve(temporary, 'isolated-build');
    await command(['node_modules/@react-router/dev/bin.cjs', 'build'], { EAGLER_REACT_BUILD_DIRECTORY: defaultBuild });
    await command(['node_modules/@react-router/dev/bin.cjs', 'build'], {
      EAGLER_REACT_BUILD_DIRECTORY: isolatedBuild,
      EAGLER_REACT_MOUNT_PATH: '/react-review/',
      EAGLER_REACT_APP_SHELL: 'isolated',
      EAGLER_REACT_APP_SHELL_ORIGIN: 'https://review.invalid',
    });
    const runtimeRelease = await writeSyntheticRuntimeRelease(resolve(temporary, 'runtime'));
    const seed = createPublicationHostSeed('web-validation-react-server', validationGames);
    seed.schema = 'eagler-touhou/site-manifest/1';
    seed.shared = {
      resourceMode: 'hosted',
      vanillaFont: 'shared/msgothic.ttc?v=f',
      unicodeFont: 'shared/unifont.otf?v=g',
    };
    for (const game of validationGames) {
      const product = PRODUCT_GAMES[game];
      Object.assign(seed.games[game], {
        runtime: `runtime/${game}/${game}.html?hosted=1&v=old`,
        ...(product.multiplayerRuntime
          ? { multiplayerRuntime: `runtime/${game}/multiplayer/${game}.html?hosted=1&v=old` }
          : {}),
        gameData: {
          path: product.package.dataTarget.slice(1),
          bytes: 4,
          sha256: 'a'.repeat(64),
          version: `sha256-${'a'.repeat(64)}`,
          layout: runtimeRelease.games[game].dataLayout,
        },
        features: { thprac: false, focusHitbox: false },
        music: { midi: { files: [], ...(product.musicCapabilities.midi ? {} : { supported: false }) } },
      });
    }
    const features = {
      schema: 'eagler-touhou/server-features/1',
      resourceMode: 'import',
      games: Object.fromEntries(
        validationGames.map(game => [
          game,
          {
            ...(PRODUCT_GAMES[game].features.languages ? { languages: ['ja'] } : {}),
            ...(PRODUCT_GAMES[game].features.thprac ? { thprac: false } : {}),
          },
        ]),
      ),
    };
    await writeFile(resolve(temporary, 'host-seed.json'), JSON.stringify(seed));
    await writeFile(resolve(temporary, 'features.json'), JSON.stringify(features));
    const packageSite = (output, build, extra = [], selection = 'react') =>
      command(
        [
          'scripts/package-server.mjs',
          `--output=${output}`,
          `--runtime-release=${resolve(temporary, 'runtime')}`,
          `--site-manifest=${resolve(temporary, 'host-seed.json')}`,
          `--feature-config=${resolve(temporary, 'features.json')}`,
          '--profile=web-validation-react-server',
          `--games=${validationGames.join(',')}`,
          '--music=midi',
          ...extra,
        ],
        { ...(selection === null ? {} : { EAGLER_FRONTEND: selection }), EAGLER_REACT_BUILD_DIRECTORY: build },
      );
    const verify = (directory) =>
      command(['scripts/verify-server-build.mjs', directory], {
        EAGLER_FRONTEND: 'invalid-verifier-environment',
        EAGLER_REACT_BUILD_DIRECTORY: resolve(temporary, 'missing'),
      });
    const main = resolve(temporary, 'main-site'),
      plain = resolve(temporary, 'plain-site'),
      isolated = resolve(temporary, 'isolated-site');
    const hosted = resolve(temporary, 'hosted-site');
    async function rejectsMutation(name, source, mutation, expected) {
      const directory = resolve(temporary, name.replaceAll(/[^a-z0-9]+/gi, '-'));
      await cp(source, directory, { recursive: true });
      await resign(directory, (deployment, release) => mutation(directory, deployment, release));
      await assert.rejects(verify(directory), expected);
    }
    context = {
      cache,
      temporary,
      defaultBuild,
      isolatedBuild,
      runtimeRelease,
      seed,
      features,
      packageSite,
      verify,
      main,
      plain,
      isolated,
      hosted,
      rejectsMutation,
    };
  });
  afterAll(async () => {
    if (Object.keys(context).length) {
      const { cache, temporary } = context;
      await rm(temporary, { recursive: true, force: true });
    }
  });
  test('unset selection publishes React and verifies independently of caller selection', async () => {
    const { defaultBuild, packageSite, verify, main } = context;

    await packageSite(main, defaultBuild, [], null);
    const deployment = await json(resolve(main, 'deployment.json'));
    assert.equal(deployment.frontend.kind, 'react');
    assert.equal(deployment.appShell, null);
    assert.ok(!deployment.files.some((item) => item.path === 'app.js'));
    await verify(main);
  });
  test('default React publication retains the retirement worker and omits legacy UI and public graph metadata', async () => {
    const { defaultBuild, packageSite, verify, plain } = context;

    await packageSite(plain, defaultBuild);
    await verify(plain);
    const deployment = await json(resolve(plain, 'deployment.json'));
    assert.equal(deployment.appShell, null);
    assert.equal(deployment.frontend.kind, 'react');
    assert.equal(deployment.frontend.mountPath, '/');
    assert.ok(deployment.files.some((item) => item.path === 'app-shell-sw.js'));
    assert.match(await readFile(resolve(plain, 'app-shell-sw.js'), 'utf8'), /registration\.unregister/);
    assert.ok(
      !deployment.files.some(
        (item) => item.path === 'app.js' || item.path.startsWith('assets/launcher/') || item.path.startsWith('.vite/'),
      ),
    );
    const artifact = await readReactFrontendArtifact({
      directory: plain,
      metadata: deployment.frontend.validationMetadata,
    });
    assert.ok(artifact.packageFiles.every((path) => deployment.files.some((item) => item.path === path)));
    assert.equal((await verifyReleaseManifest(plain)).parameters.frontend.kind, 'react');
    const runtime = await verifyRuntimePublication(plain, await json(resolve(plain, 'site-manifest.json')));
    assert.equal(
      runtime.groups.length,
      validationGames.reduce(
        (count, game) => count + 1 + Number(Boolean(PRODUCT_GAMES[game].multiplayerRuntime)),
        0,
      ),
    );
  });
  test('isolated React publication rebuilds its SW against final Host bytes and actual graph', async () => {
    const { isolatedBuild, packageSite, verify, isolated } = context;

    await packageSite(isolated, isolatedBuild, ['--site-url=https://review.invalid/react-review/']);
    await verify(isolated);
    const deployment = await json(resolve(isolated, 'deployment.json'));
    const graph = deployment.frontend.validationMetadata.graph;
    assert.ok(graph.shellFiles.every((path) => deployment.appShell.entries.includes(path)));
    assert.ok(
      deployment.appShell.entries.every((path) => !path.startsWith('runtime/') && path !== 'runtime-manifest.json'),
    );
    assert.equal(
      deployment.appShell.runtimeManifest.sha256,
      createHash('sha256')
        .update(await readFile(resolve(isolated, 'runtime-manifest.json')))
        .digest('hex'),
    );
    assert.notEqual(
      await readFile(resolve(isolated, 'app-shell-sw.js'), 'utf8'),
      await readFile(resolve(isolatedBuild, 'client/app-shell-sw.js'), 'utf8'),
    );
  });
  test('cross-UI frontend refresh rejects without changing any deployment file', async () => {
    const { temporary, main, plain, isolated } = context;

    for (const target of [plain, isolated]) {
      const before = await fileHashes(target);
      await assert.rejects(
        command(['scripts/refresh-deployment-app-shell.mjs', target, '--frontend'], { EAGLER_FRONTEND: 'main' }),
        /EAGLER_FRONTEND/,
      );
      assert.deepEqual(await fileHashes(target), before);
    }
    const retired = resolve(temporary, 'retired-declaration');
    await cp(main, retired, { recursive: true });
    await resign(retired, async (deployment) => {
      delete deployment.frontend;
    });
    const before = await fileHashes(retired);
    await assert.rejects(command(['scripts/refresh-deployment-app-shell.mjs', retired]), /Retired UI deployments/);
    assert.deepEqual(await fileHashes(retired), before);
  });
  test('wrong or absent isolated site URL and unknown selection preserve existing output', async () => {
    const { temporary, defaultBuild, isolatedBuild, packageSite } = context;

    const output = resolve(temporary, 'preserved');
    await mkdir(output);
    await writeFile(resolve(output, 'sentinel'), 'keep');
    for (const extra of [
      [],
      ['--site-url=https://other.invalid/react-review/'],
      ['--site-url=https://review.invalid/'],
    ]) {
      await assert.rejects(packageSite(output, isolatedBuild, extra), /React (?:App Shell|frontend artifact mount)/);
      assert.equal(await readFile(resolve(output, 'sentinel'), 'utf8'), 'keep');
    }
    await assert.rejects(packageSite(output, defaultBuild, [], 'typo'), /EAGLER_FRONTEND/);
    await assert.rejects(packageSite(output, resolve(temporary, 'not-built')), /React frontend artifact is missing/);
    assert.deepEqual(await readdir(output), ['sentinel']);
  });
  test('hosted React publication preserves DATA, package, and shared-font ownership', async () => {
    const { temporary, defaultBuild, features, verify, hosted } = context;

    const assets = resolve(temporary, 'synthetic-assets'),
      artwork = resolve(temporary, 'empty-artwork');
    await mkdir(assets);
    await mkdir(artwork);
    await writeFile(resolve(assets, 'th08.dat'), 'synthetic retail DATA');
    await writeFile(resolve(assets, 'msgothic.ttc'), 'synthetic font');
    await writeFile(resolve(assets, 'unifont.otf'), 'synthetic font');
    await writeFile(
      resolve(temporary, 'hosted-features.json'),
      JSON.stringify({ ...features, resourceMode: 'hosted' }),
    );
    await command(
      [
        'scripts/package-server.mjs',
        `--output=${hosted}`,
        `--runtime-release=${resolve(temporary, 'runtime')}`,
        `--feature-config=${resolve(temporary, 'hosted-features.json')}`,
        '--profile=web-validation-react-server',
        '--games=th08',
        '--music=midi',
        `--artwork-dir=${artwork}`,
        `--th08-assets=${assets}`,
        `--font=${resolve(assets, 'unifont.otf')}`,
        `--vanilla-font=${resolve(assets, 'msgothic.ttc')}`,
      ],
      { EAGLER_FRONTEND: 'react', EAGLER_REACT_BUILD_DIRECTORY: defaultBuild },
    );
    await verify(hosted);
    const deployment = await json(resolve(hosted, 'deployment.json'));
    assert.equal(deployment.resourceMode, 'hosted');
    assert.ok(deployment.files.some((item) => item.path === 'th08.package.json'));
    assert.ok(deployment.files.some((item) => item.path === 'shared/msgothic.ttc'));
  });
  test('DATA-import publication omits game DATA while retaining fonts and runtime', async()=>{
    const {temporary,defaultBuild,verify,hosted}=context;
    const sourceManifest=await json(resolve(hosted,'site-manifest.json'));
    const output=resolve(temporary,'data-import-site');
    await command([
      'scripts/package-server.mjs',`--output=${output}`,`--runtime-release=${resolve(temporary,'runtime')}`,
      `--feature-config=${resolve(temporary,'hosted-features.json')}`,'--profile=web-validation-react-server',
      '--games=th08','--music=midi','--game-data-import-only=1',
      `--artwork-dir=${resolve(temporary,'empty-artwork')}`,
      `--th08-assets=${resolve(temporary,'synthetic-assets')}`,
      `--font=${resolve(temporary,'synthetic-assets/unifont.otf')}`,`--vanilla-font=${resolve(temporary,'synthetic-assets/msgothic.ttc')}`,
    ],{EAGLER_FRONTEND:'react',EAGLER_REACT_BUILD_DIRECTORY:defaultBuild});
    await verify(output);
    const manifest=await json(resolve(output,'site-manifest.json'));
    const deployment=await json(resolve(output,'deployment.json'));
    assert.equal(manifest.shared.resourceMode,'hosted');assert.equal(manifest.shared.gameDataImportOnly,true);
    const descriptor=await json(resolve(output,manifest.games.th08.package.descriptor));
    const dataPath=descriptor.files[descriptor.runtimeRequirement.dataFile].source;
    assert.ok(!deployment.files.some(file=>file.path===dataPath));
    assert.ok(deployment.files.some(file=>file.path==='shared/msgothic.ttc'));
    assert.equal(manifest.games.th08.gameData.sha256,sourceManifest.games.th08.gameData.sha256);
  });
  test('external React publication preserves remote package identities without payloads', async () => {
    const { temporary, defaultBuild, features, verify, hosted } = context;

    const external = resolve(temporary, 'external-site');
    await writeFile(
      resolve(temporary, 'external-features.json'),
      JSON.stringify({ ...features, resourceMode: 'external' }),
    );
    const externalArgs = [
      'scripts/package-server.mjs',
      `--runtime-release=${resolve(temporary, 'runtime')}`,
      `--site-manifest=${resolve(hosted, 'site-manifest.json')}`,
      `--feature-config=${resolve(temporary, 'external-features.json')}`,
      '--profile=web-validation-react-server',
      '--games=th08',
      '--music=midi',
    ];
    const environment = { EAGLER_FRONTEND: 'react', EAGLER_REACT_BUILD_DIRECTORY: defaultBuild };
    await command([...externalArgs, `--output=${external}`], environment);
    await verify(external);
    const deployment = await json(resolve(external, 'deployment.json'));
    assert.equal(deployment.resourceMode, 'external');
    assert.ok(deployment.files.some((item) => item.path === 'th08.package.json'));
    assert.ok(deployment.files.every((item) => !/^(?:games|shared)\//.test(item.path)));
  });
  test('graph omission fails despite fresh release hashes', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'graph omission fails despite fresh release hashes',
      plain,
      async (_, deployment) => {
        deployment.frontend.validationMetadata.graph.shellFiles.pop();
      },
      /React App Shell graph differs/,
    );
  });
  test('frontend provenance mismatch fails', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'frontend provenance mismatch fails',
      plain,
      async (_, __, release) => {
        release.parameters.frontend.mountPath = '/other/';
      },
      /frontend does not match Release Manifest provenance/,
    );
  });
  test('disabled offline mode rejects a noncanonical retirement worker', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'disabled offline mode rejects a noncanonical retirement worker',
      plain,
      async (directory) => {
        await writeFile(resolve(directory, 'app-shell-sw.js'), '// unexpected worker');
      },
      /disabled React App Shell/,
    );
  });
  test('isolated permission cannot move to another origin', async () => {
    const { isolated, rejectsMutation } = context;
    await rejectsMutation(
      'isolated permission cannot move to another origin',
      isolated,
      async (_, deployment) => {
        deployment.siteUrl = 'https://other.invalid/react-review/';
      },
      /exact isolated origin and mount/,
    );
  });
  test('missing inert React migration entry fails structural verification', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'missing inert React migration entry fails structural verification',
      plain,
      async (directory, deployment) => {
        for (const item of deployment.files.filter((item) => /^assets\/.+\.js$/.test(item.path))) {
          const source = await readFile(resolve(directory, item.path), 'utf8');
          if (source.includes('originMigrationOpen'))
            await writeFile(
              resolve(directory, item.path),
              source.replaceAll('originMigrationOpen', 'missingMigrationOpen'),
            );
        }
      },
      /React UI is missing its inert Site Manifest governed origin migration entry/,
    );
  });
  test('hosted shared-font targets remain a required React UI contract', async () => {
    const { hosted, rejectsMutation } = context;
    await rejectsMutation(
      'hosted shared-font targets remain a required React UI contract',
      hosted,
      async (directory, deployment) => {
        for (const item of deployment.files.filter((item) => /^assets\/.+\.js$/.test(item.path))) {
          const source = await readFile(resolve(directory, item.path), 'utf8');
          await writeFile(resolve(directory, item.path), source.replaceAll('/msgothic.ttc', '/wrong-font.ttc'));
        }
      },
      /host shared font target mismatch: \/msgothic.ttc/,
    );
  });
  test('Runtime identity is still checked with React SW disabled', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'Runtime identity is still checked with React SW disabled',
      plain,
      async (directory, deployment) => {
        const file = deployment.files.find((item) => /^runtime\/.+\.wasm$/.test(item.path));
        await writeFile(resolve(directory, file.path), 'changed-runtime');
      },
      /(?:Runtime|runtime).*(?:mismatch|identity)|(?:mismatch|identity).*(?:Runtime|runtime)/,
    );
  });
  test('DATA identity is still checked with React SW disabled', async () => {
    const { plain, rejectsMutation } = context;
    await rejectsMutation(
      'DATA identity is still checked with React SW disabled',
      plain,
      async (directory) => {
        const host = await json(resolve(directory, 'site-manifest.json'));
        host.games.th06.gameData.bytes = 0;
        await writeFile(resolve(directory, 'site-manifest.json'), JSON.stringify(host));
      },
      /(?:game data identity|gameData|data identity|invalid Site Manifest games)/,
    );
  });
});
