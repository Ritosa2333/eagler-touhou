import {isolateGitFixture} from '../../tools/testing/git-fixture.mjs';
import {test,onTestFinished} from 'vitest';
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile, readdir, copyFile, readFile } from "node:fs/promises";
import {execFile, execFileSync} from "node:child_process";
import {createServer} from 'node:http';
import {promisify} from 'node:util';
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { loadRuntimeBuildConfig } from "../lib/runtime-build-profiles.mjs";
import { WORKSPACE_REPOSITORIES } from "../lib/workspace-layout.mjs";
import { loadSourceLayout } from "../lib/source-layout.mjs";
import { planRuntimeSourceBuild } from "../lib/runtime-source-plan.mjs";
import {runtimeBuildInputKey, runtimeBuildJobs} from '../lib/runtime-build-inputs.mjs';
import {contentAtRevision} from '../scripts/import-release-content.mjs';

async function installReleasePlanner(root) {
  for (const path of ['tools/ports/runtime-sources.mjs', 'launcher/scripts/plan-runtime-updates.mjs',
      'launcher/scripts/import-release-content.mjs']) {
    await mkdir(dirname(resolve(root, path)), {recursive: true});
    await copyFile(new URL('../../' + path, import.meta.url), resolve(root, path));
  }
  return resolve(root, 'launcher/scripts/plan-runtime-updates.mjs');
}

test('historical content declarations resolve format dependencies from the requested revision', async () => {
  onTestFinished(isolateGitFixture());
  const root=await mkdtemp(resolve(tmpdir(),'eagler-content-history-'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  const put=async(path,content)=>{await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),content);};
  const commit=()=>{git('add','.');git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','fixture');return git('rev-parse','HEAD');};
  try {
    git('init','-q');await put('common/contracts/product-catalog.mjs','export const PRODUCT_GAMES={};');
    await put('launcher/lib/content-definition.mjs','export const PRODUCT_CONTENT={legacy:true};');
    const legacy=commit();assert.deepEqual(await contentAtRevision(git,legacy),{legacy:true});
    const script = await installReleasePlanner(root);
    await put('common/contracts/product-catalog.mjs', 'export const PRODUCT_GAMES={th075:{features:{}}};');
    await put('tools/ports/workspace.json', JSON.stringify({repositories: {th075: 'ports/th075'}}));
    await put('tools/ports/runtime-builds.json', JSON.stringify({games: {th075: {
      workspaceRepository: 'th075', variants: {normal: {}},
      sourceBuild: {kind: 'node', commonInputs: ['formats/th075-content.mjs']},
    }}}));
    await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="first";');
    await put('launcher/lib/content-definition.mjs','import {RESOURCE_LAYOUT} from "./contracts/th075-content.mjs";export const PRODUCT_CONTENT={th075:{dataLayout:RESOURCE_LAYOUT}};');
    const first=commit();await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="second";');
    const second=commit();await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="uncommitted";');
    assert.equal((await contentAtRevision(git,first)).th075.dataLayout,'first');
    assert.equal((await contentAtRevision(git,second)).th075.dataLayout,'second');
    const plan = (from, to) => JSON.parse(execFileSync(process.execPath, [script, from, to], {encoding: 'utf8'}))
      .updates.map(({game, rebuild, resources}) => [game, rebuild, resources]);
    assert.deepEqual(plan(first, second), [['th075', true, true]], 'a changed DATA layout needs new resources');
    await put('common/formats/th075-content.mjs', 'export const RESOURCE_LAYOUT="second"; export const codec=2;');
    assert.deepEqual(plan(second, commit()), [['th075', true, false]], 'a codec change keeps the same DATA layout');
  } finally {await rm(root,{recursive:true,force:true});}
});

test('candidate downloads resume received bytes and restart if the server ignores Range', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'eagler-download-resume-'));
  const body = Buffer.from(Array.from({length:16384},(_,i)=>(i*17+(i>>8))&255)), requests = new Map();
  const server = createServer((request, response) => {
    assert.equal(request.headers['accept-encoding'],'identity');
    const history = requests.get(request.url) ?? []; requests.set(request.url,history);
    history.push(request.headers.range ?? null);
    const offset = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? 0);
    if (history.length === 1) {
      response.writeHead(200,{'Content-Length':body.length,'Accept-Ranges':'bytes'});
      response.write(body.subarray(0,2048));
      setTimeout(()=>response.destroy(),30);
    } else if (offset && request.url === '/resume') {
      response.writeHead(206,{'Content-Length':body.length-offset,'Content-Range':`bytes ${offset}-${body.length-1}/${body.length}`});
      response.end(body.subarray(offset));
    } else {response.writeHead(200,{'Content-Length':body.length});response.end(body);}
  });
  try {
    await new Promise(yes=>server.listen(0,'127.0.0.1',yes));
    const source = new URL('../lib/runtime-candidate-download.mjs',import.meta.url).href;
    const code = `import {downloadRuntimeInput} from ${JSON.stringify(source)}; process.stdout.write(downloadRuntimeInput(process.argv[1],process.argv[2],{maxBytes:65536,timeout:3}));`;
    for (const path of ['/resume','/ignore']) {
      const {stdout} = await promisify(execFile)(process.execPath,['--input-type=module','-e',code,
        `http://127.0.0.1:${server.address().port}${path}`,resolve(root,path.slice(1))],{encoding:null});
      assert.deepEqual(stdout,body);
    }
    assert.deepEqual(requests.get('/resume'),[null,'bytes=2048-']);
    assert.deepEqual(requests.get('/ignore'),[null,'bytes=2048-',null]);
  } finally {server.closeAllConnections();await new Promise(yes=>server.close(yes));await rm(root,{recursive:true,force:true});}
});

test('candidate recipe inventory runs before installing compiler dependencies', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'eagler-recipe-inventory-'));
  const script = resolve(root, 'launcher/scripts/build-runtime-candidate.mjs');
  try {
    for (const path of ['launcher/scripts', 'launcher/lib', 'common/contracts', 'tools/ports']) await mkdir(resolve(root,path), {recursive:true});
    for (const path of ['launcher/scripts/build-runtime-candidate.mjs', 'launcher/lib/pc98-candidate-inputs.mjs', 'common/contracts/product-catalog.mjs',
      'tools/ports/runtime-sources.mjs', 'tools/ports/workspace.json', 'tools/ports/runtime-builds.json'])
      await copyFile(new URL('../../'+path,import.meta.url),resolve(root,path));
    const plan = resolve(root, 'plan.json');
    await writeFile(plan, JSON.stringify({updates:[{game:'th06'}, {game:'th07'}, {game:'th10'}, {game:'thsss'}]}));
    assert.deepEqual(JSON.parse(execFileSync(process.execPath,[script,'--missing',plan],{encoding:'utf8'})),[]);
    const games = JSON.parse(execFileSync(process.execPath,[script,'--list'],{encoding:'utf8'}));
    assert.ok(games.includes('th20'));
    const paths = () => JSON.parse(execFileSync(process.execPath,[script,'--sources',JSON.stringify(games)],{encoding:'utf8',stdio:'pipe'}));
    const inputs = paths();
    assert.equal(inputs.th09.paths, 'ports/th09');
    assert.equal(inputs.th19.paths, 'ports/th19');
    assert.equal(inputs.th14.paths, 'ports/th14\nports/th14-mp');
    assert.equal(inputs.th128.emsdk, '4.0.22');
    assert.equal(inputs.th10.emsdk, '6.0.9');
    assert.equal(inputs.th11.paths, 'ports/th11\nports/th11-mp\nnative/assets/fonts');
    assert.equal(inputs.th05.paths, 'ports/th05\nports/th05-mp');
    assert.equal(inputs.th128.paths, 'ports/th128\nports/th128-mp');
    const workspace = resolve(root, 'tools/ports/workspace.json');
    const layout = JSON.parse(await readFile(workspace,'utf8'));
    layout.repositories.th10mp = 'ports/alternate';
    await writeFile(workspace, JSON.stringify(layout));
    assert.equal(paths().th10.paths, 'ports/th10\nports/alternate');
    const config = resolve(root, 'tools/ports/runtime-builds.json');
    const builds = JSON.parse(await readFile(config, 'utf8'));
    const base = builds.games.th128.variants.multiplayer.baseRuntime;
    delete builds.games.th128.variants.multiplayer.baseRuntime;
    await writeFile(config, JSON.stringify(builds));
    assert.throws(paths, /missing base Runtime/);
    builds.games.th128.variants.multiplayer.baseRuntime = base;
    builds.games.th10.candidate = 'unknown';
    await writeFile(config, JSON.stringify(builds));
    assert.deepEqual(JSON.parse(execFileSync(process.execPath,[script,'--missing',plan],{encoding:'utf8'})),['th10']);
  } finally {await rm(root,{recursive:true,force:true});}
});

test('Runtime cache reuses frontend-only changes and invalidates native inputs and production base', async () => {
  onTestFinished(isolateGitFixture());
  const root = await mkdtemp(resolve(tmpdir(),'eagler-runtime-key-'));
  const git = (...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  const put = async(path,value)=>{await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),value);};
  const commit = ()=>{git('add','.');git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','fixture');return git('rev-parse','HEAD');};
  const plan = (game='th06')=>({head:git('rev-parse','HEAD'),baseReleaseId:'sha256-'+'a'.repeat(64),updates:[{game,rebuild:true}]});
  try {
    git('init','-q');
    await put('tools/ports/workspace.json',JSON.stringify({repositories:{main:'ports/alternate'}}));
    await put('tools/ports/runtime-builds.json',JSON.stringify({games:{
      th14:{candidate:'th14',workspaceRepository:'main',variants:{normal:{}}},
      th06:{candidate:'cmake',workspaceRepository:'main',
        sourceBuild:{kind:'cmake',workspaceInputs:['launcher/lib/program-input.mjs','native/assets/fonts/touch.ttf']},variants:{normal:{}}}}}));
    await put('launcher/lib/program-input.mjs','export const identity = 1;');
    await put('native/assets/fonts/touch.ttf','embedded');
    await put('ports/alternate/game.cpp','native');await put('common/shared.hpp','shared');
    await put('launcher/scripts/build-runtime-candidate.mjs', 'import "../lib/compiler.mjs";');
    await put('launcher/scripts/assemble-th14-runtime.mjs', 'import "../lib/template.mjs";');
    await put('launcher/lib/template.mjs', 'export const version = 1;');
    await put('launcher/lib/compiler.mjs', 'export const compiler = 1;');commit();
    const original=runtimeBuildInputKey(root,'th06',plan());
    for (const file of ['launcher/app/components/Card.tsx','docs/TOUHOU_PROGRESS.md','launcher/app/routes/help.tsx',
      'launcher/src/launcher/keyboard-mapping.mts','launcher/app/i18n/zh.json','ports/alternate/docs/guide.txt',
      'ports/alternate/scripts/build.test.mjs','ports/alternate/tests/fixture.cpp','ports/alternate/README.md',
      'ports/alternate/scripts/run-core-tests.sh','ports/alternate/audit/source-contracts/input-test.py',
      'ports/alternate/audit/source-contracts/window-mode-contract.mjs','ports/alternate/audit/source-contracts/inventory.json',
      'common/tests/resource-gate.mjs','tools/build/compiler.test.mjs','tools/ports/sync.mjs']) {
      await put(file, 'frontend or diagnostics');
    }
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original,'local notes and tests are not build inputs');
    commit();
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    for (const path of ['launcher/scripts/plan-runtime-updates.mjs', 'launcher/lib/publication.mjs',
      '.github/workflows/launcher-deploy.yml', 'tools/ci/publication-test.py', 'ports/th03/game.cpp', 'ports/th06/game.cpp']) {
      await put(path, 'publication or another title');commit();
      assert.equal(runtimeBuildInputKey(root,'th06',plan()),original, path);
    }
    const assemblyKey = () => runtimeBuildInputKey(root, 'th14', plan('th14'));
    const assembled = assemblyKey();
    await put('launcher/scripts/assemble-th14-runtime.mjs', 'import {version} from "../lib/template.mjs"; console.log(version);');
    assert.throws(assemblyKey, /clean source/);
    commit();
    const revised = assemblyKey();
    assert.notEqual(revised, assembled);
    await put('launcher/lib/template.mjs', 'export const version = 2;');commit();
    assert.notEqual(assemblyKey(), revised);
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    await put('launcher/lib/compiler.mjs', 'export const compiler = 2;');commit();
    const compiler = runtimeBuildInputKey(root,'th06',plan());assert.notEqual(compiler,original);
    assert.notEqual(runtimeBuildInputKey(root,'th06',plan(),'different-sdk'),compiler);
    await put('ports/alternate/scripts/generate-purple-thprac.mjs', '// emits a game header');
    assert.throws(()=>runtimeBuildInputKey(root,'th06',plan()),/clean source/);
    commit();
    const generator = runtimeBuildInputKey(root,'th06',plan());assert.notEqual(generator,compiler);
    await put('ports/alternate/game.cpp','native changed');
    assert.throws(()=>runtimeBuildInputKey(root,'th06',plan()),/clean source/);
    commit();const native=runtimeBuildInputKey(root,'th06',plan());assert.notEqual(native,generator);
    await put('common/shared.hpp','shared changed');commit();assert.notEqual(runtimeBuildInputKey(root,'th06',plan()),native);
    const shared = runtimeBuildInputKey(root, 'th06', plan());
    await put('launcher/lib/program-input.mjs', 'export const identity = 2;');
    assert.throws(()=>runtimeBuildInputKey(root,'th06',plan()),/clean source/);
    commit();
    const program = runtimeBuildInputKey(root,'th06',plan());
    assert.notEqual(program,shared);
    await put('native/assets/fonts/unused.ttf','not embedded');commit();
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),program);
    await put('native/assets/fonts/touch.ttf','updated');
    assert.throws(()=>runtimeBuildInputKey(root,'th06',plan()),/clean source/);
    commit();
    assert.notEqual(runtimeBuildInputKey(root,'th06',plan()),program);
    assert.notEqual(runtimeBuildInputKey(root,'th06',{...plan(),baseReleaseId:'sha256-'+'b'.repeat(64)}),runtimeBuildInputKey(root,'th06',plan()));
    const planner = await installReleasePlanner(root);
    await put('common/contracts/product-catalog.mjs', 'export const PRODUCT_GAMES={th06:{features:{}},th14:{features:{}}};');
    const before = commit();
    const cmake = runtimeBuildInputKey(root, 'th06', plan()), other = assemblyKey();
    await put('launcher/scripts/package-cmake-runtime.mjs', 'export const profile = 1;');
    const after = commit();
    const {updates} = JSON.parse(execFileSync(process.execPath, [planner, before, after], {encoding: 'utf8'}));
    assert.deepEqual(updates.map(({game, rebuild, resources}) => [game, rebuild, resources]), [['th06', true, false]]);
    assert.notEqual(runtimeBuildInputKey(root, 'th06', plan()), cmake);
    assert.equal(assemblyKey(), other);
    for (const input of ['../ports/th03/header.h', 'C:/outside.cpp', '/tmp/file', 'ports/th03/header.h',
      'launcher/lib//input', 'launcher/lib/../input', 'launcher/lib/first\nother', 'native/assets/**',
      'native/assets/./file', 'native/assets/fonts\\input', 42]) {
      await put('tools/ports/runtime-builds.json',JSON.stringify({games:{th06:{workspaceRepository:'main',
        sourceBuild:{kind:'node',build:['build.mjs'],workspaceInputs:[input]},variants:{normal:{}}}}}));
      assert.throws(()=>runtimeBuildInputKey(root, 'th06', plan()), /invalid sourceBuild workspaceInputs/);
    }
  } finally {await rm(root,{recursive:true,force:true});}
});

test('cloud compiler workers are bounded by CPU and available memory, with serial local defaults', () => {
  assert.equal(runtimeBuildJobs({}, 16, 'MemAvailable: 20000000 kB'), 1);
  assert.equal(runtimeBuildJobs({EAGLER_BUILD_JOBS:'auto'}, 4, 'MemAvailable: 12000000 kB'), 4);
  assert.equal(runtimeBuildJobs({EAGLER_BUILD_JOBS:'auto'}, 16, 'MemAvailable: 6000000 kB'), 1);
  assert.equal(runtimeBuildJobs({EAGLER_BUILD_JOBS:'auto'}, 2, 'MemAvailable: 20000000 kB'), 2);
  assert.equal(runtimeBuildJobs({EAGLER_BUILD_JOBS:'auto'}, 16, ''), 1);
  assert.throws(() => runtimeBuildJobs({EAGLER_BUILD_JOBS:'invalid'}), /EAGLER_BUILD_JOBS/);
});

test("release planning separates publication changes from game compilation", async () => {
  onTestFinished(isolateGitFixture());
  const root = await mkdtemp(resolve(tmpdir(), "eagler-release-plan-"));
  const git = (...args) => execFileSync("git", args, {cwd: root, encoding: "utf8"}).trim();
  async function put(path, value) {
    const target = resolve(root, path);
    await mkdir(dirname(target), {recursive: true});
    await writeFile(target, value);
  }
  const commit = () => {git("add", "."); git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"); return git("rev-parse", "HEAD");};
  try {
    git("init", "-q");
    await put("launcher/config/runtime-builds.json", JSON.stringify({defaults: {}, games: {
      th08: {workspaceRepository: "port", sourceBuild: {kind: 'node', build: ['portable/build.mjs'],
        commonInputs: ['formats/fixture.mjs', 'include/forced.hpp'], workspaceInputs: ['launcher/lib/disk-layout.mjs', 'native/assets/fonts/touch.ttf']},
        variants: {normal: {}, multiplayer: {workspaceRepository: 'portmp'}}},
      th03: {workspaceRepository:"classic",variants:{normal:{},multiplayer:{sameSourceAs:"normal"}}},
      th10: {workspaceRepository: "alignment", variants: {normal: {}}},
    }}));
    await put("launcher/config/workspace.json", JSON.stringify({repositories: {port: "ports/th08", portmp: "ports/th08-mp", alignment: "ports/th10", classic:"ports/th03"}}));
    const product = {features: {languages: false}, runtime: './runtime/th08/th08.html',
      multiplayerRuntime: './runtime/th08/multiplayer/th08.html',
      multiplayer: {inputTiming: {rollbackLimit: 0, rollbackDefault: false}},
      musicRuntime: {localOggConfigureMode: 'runtime-selection', requiresCompleteOgg: true},
      package: {musicMounts: {ogg: '/music'}}};
    const alignment = {features: {languages: false}, runtime: './runtime/th10/th10.html',
      multiplayerRuntime: './runtime/th10/multiplayer/th10.html'};
    const products={th08:product,th10:alignment,th03:{testOnly:true}};
    const putProduct = () => put("common/contracts/product-catalog.mjs",
      `export const HOST_PROTOCOL="fixture", PRODUCT_FEATURE_POLICY={}, PRODUCT_GAMES=${JSON.stringify(products)};`);
    await putProduct();
    await put('launcher/lib/content-definition.mjs',`export const PRODUCT_CONTENT={th08:{files:['original']},th10:{files:['original']}};`);
    await put("launcher/lib/runtime-generations.mjs", "// publication before");
    await put("ports/th08/runtime.cpp", '#include "shared-a.hpp"\n// game before');
    await put("common/include/shared-a.hpp", '#include "shared-b.hpp"');
    const roomHud = 'common/tools/web-room-hud.mjs';
    await put(roomHud, await readFile(new URL('../../' + roomHud, import.meta.url)));
    await put("ports/th08-mp/portable/build.mjs", "import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';");
    await put("common/src/overlay/WebRoomHud.cpp", "// before");
    await put("common/include/forced.hpp", "// before");
    await put("common/include/shared-b.hpp", '// shared before');
    await put("common/formats/fixture.mjs", "// codec before");
    await put("launcher/lib/disk-layout.mjs", "// disk input before");
    await put("native/assets/fonts/touch.ttf", "font before");
    const script = await installReleasePlanner(root);
    const base = commit();
    git('mv', 'launcher/config/runtime-builds.json', 'launcher/config/workspace.json', 'tools/ports');
    await put("launcher/lib/runtime-generations.mjs", "// publication after");
    const publication = commit();
    const games = Object.fromEntries(['th08', 'th10'].map(game => [game, {
      runtime: `runtime/${game}/current/${game}.html`, multiplayerRuntime: `runtime/${game}/multiplayer/current/${game}.html`,
    }]));
    await put('deployed-site.json', JSON.stringify({games}));
    await put('deployed-release.json', JSON.stringify({files: Object.values(games).flatMap(entry =>
      Object.values(entry).map(path => ({path})))}));
    const plan = (head, from=base) => JSON.parse(execFileSync(process.execPath, [script, from, head,
      resolve(root, 'deployed-site.json'), resolve(root, 'deployed-release.json')], {
      encoding: "utf8", env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
    }));
    assert.deepEqual(plan(publication).updates, []);
    await put('ports/th08/web/program.test.mjs', '// gameplay check');
    await put('ports/th08/scripts/link-runtime.mjs', '// link local development output');
    await put('ports/th08/scripts/run-core-tests.sh', '# run core tests');
    await put('ports/th08/audit/source-contracts/frame-test.py', '# source check');
    await put('ports/th08/audit/source-contracts/input.mjs', '// source check');
    await put('ports/th08/audit/source-contracts/inventory.json', '{}');
    await put('ports/th08/docs/credits.txt', 'attribution');
    assert.deepEqual(plan(commit()).updates, [], 'tests, local links and documentation never replace an installed game');
    await put('launcher/lib/disk-layout.mjs', '// disk input after');
    assert.deepEqual(plan(commit()).updates.map(({game,rebuild,resources}) => [game,rebuild,resources]),
      [['th08',true,false]], 'consume launcher-owned program inputs only in their declared game');
    await put('launcher/lib/disk-layout.mjs', '// disk input before');
    await put('native/assets/fonts/unused.ttf', 'device only');
    assert.deepEqual(plan(commit()).updates, []);
    await put('native/assets/fonts/touch.ttf', 'font after');
    assert.deepEqual(plan(commit()).updates.map(({game,rebuild,resources}) => [game,rebuild,resources]),
      [['th08',true,false]], 'an embedded font rebuilds its consumer without republishing original files');
    await put('native/assets/fonts/touch.ttf', 'font before');
    const sourceModule = 'tools/ports/runtime-sources.mjs';
    const original = await readFile(resolve(root, sourceModule), 'utf8');
    await put(sourceModule, original + '\nexport const toolchainRevision = 2;\n');
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => [game, rebuild, resources]), [
      ['th08', true, false], ['th10', true, false],
    ], 'changing the source resolver rebuilds published programs without adding the unpublished game');
    await put(sourceModule, original);
    await put("common/browser/unreferenced.mjs", '// unused helper');
    assert.deepEqual(plan(commit()).updates, [], 'unconsumed shared helpers do not rebuild games');
    await put("common/include/shared-b.hpp", '// shared after');
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game: 'th08', rebuild: true, resources: false}], 'shared headers rebuild their transitive consumers');
    await put("common/include/shared-b.hpp", '// shared before');
    await put("common/src/overlay/WebRoomHud.cpp", "// changed");
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => [game, rebuild, resources]),
      [['th08', true, false]], 'the shared room HUD rebuilds its users through the build helper');
    await put("common/src/overlay/WebRoomHud.cpp", "// before");
    await put("common/include/forced.hpp", "// changed");
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => [game, rebuild, resources]),
      [['th08', true, false]], 'an explicit common input need not also be spelled out by the builder');
    await put("common/include/forced.hpp", "// before");
    commit();
    await put("launcher/scripts/package-server.mjs", "// assembly metadata only");
    await put("launcher/server/thcrap-static-pack.mjs", "// validate existing font files");
    await put("launcher/lib/th08-resource-parameters.mjs", "// validate only this game's resource candidate");
    assert.deepEqual(plan(commit()).updates, [], 'assembly and validation changes reuse published resources');
    await put("launcher/server/th08-thcrap-compiler.mjs", "// changed title-specific language output");
    assert.deepEqual(plan(commit()).updates.map(({game, resources}) => ({game, resources})),
      [{game: 'th08', resources: true}], 'title-specific language preparation invalidates only that title');
    git("rm", "launcher/server/th08-thcrap-compiler.mjs");
    commit();

    await put("common/formats/fixture.mjs", "// codec after");
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game: 'th08', rebuild: true, resources: false}], 'a shared format rebuilds only its declared consumers');
    await put("common/formats/fixture.mjs", "// codec before");
    commit();
    delete product.musicRuntime.requiresCompleteOgg;
    product.musicRuntime.startupTracks = ['title.ogg', 'stage1.ogg'];
    product.musicRuntime.progressiveMultiplayer = true;
    await putProduct();
    assert.deepEqual(plan(commit()).updates, [], 'waiting for existing opening tracks does not republish resource files');
    product.multiplayer.inputTiming = {rollbackLimit: 6, sendPredictionLimit: 6, rollbackDefault: true};
    await putProduct();
    assert.deepEqual(plan(commit()).updates, [], 'enabling rollback reuses the installed game files');
    product.package.musicMounts.ogg = '/bgm';
    await putProduct();
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game: 'th08', rebuild: false, resources: true}], 'changing the resource mount still requires resource publication');
    await put("ports/th08/runtime.cpp", "// game after");
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild}) => ({game, rebuild})), [{game: "th08", rebuild: true}]);
    await put("ports/th10/runtime.cpp", "// source changes require a real build");
    assert.equal(plan(commit()).updates.find(update=>update.game==='th10').rebuild,true);
    product.package.musicMounts.ogg = '/music';await putProduct();
    await put('launcher/lib/content-definition.mjs',`export const PRODUCT_CONTENT={th08:{files:['original']},th10:{files:['new']}};`);
    assert.deepEqual(plan(commit()).updates.filter(update=>update.resources).map(update=>update.game),['th10']);
    const nextConfig=JSON.parse(git('show','HEAD:tools/ports/runtime-builds.json'));
    nextConfig.games.th143={workspaceRepository:'port',variants:{normal:{}}};
    await put('tools/ports/runtime-builds.json',JSON.stringify(nextConfig));
    products.th143={testOnly:true,importOnly:true,localLanguageOptions:[{id:'ja',pack:null}],features:{languages:false},
      runtime:'./runtime/th143/th143.html',package:{dataTarget:'/th143.dat'}};
    await putProduct();
    const importContent={th08:{files:['original']},th10:{files:['new']},
      th143:{dataLayout:'layout',importIdentity:{bytes:4,sha256:'a'.repeat(64)}}};
    await put('launcher/lib/content-definition.mjs',`export const PRODUCT_CONTENT=${JSON.stringify(importContent)};`);
    const firstPublication=plan(commit()).updates.find(update=>update.game==='th143');
    assert.deepEqual(firstPublication,{game:'th143',rebuild:true,resources:false,testOnly:true,newGame:true,managedImport:true},
      'a declared import-only beta can publish its first program with the changed existing games');
    games.th143={runtime:'runtime/th143/current/th143.html'};
    await put('deployed-site.json',JSON.stringify({games}));
    await put('deployed-release.json',JSON.stringify({files:Object.values(games).flatMap(entry=>Object.values(entry).map(path=>({path})))}));
    const publishedImport=commit();
    importContent.th143.importIdentity.sha256='b'.repeat(64);
    await put('launcher/lib/content-definition.mjs',`export const PRODUCT_CONTENT=${JSON.stringify(importContent)};`);
    assert.equal(plan(commit(),publishedImport).updates.find(update=>update.game==='th143').resources,true,
      'changing an already published import identity still requires a resource migration');
    const th03Base = git("rev-parse","HEAD");
    const th03Only = head => JSON.parse(execFileSync(process.execPath, [script, th03Base, head], {encoding: "utf8"})).updates
      .map(({game,rebuild,resources,testOnly})=>({game,rebuild,resources,testOnly}));
    const expected = [{game:"th03",rebuild:true,resources:false,testOnly:true}];
    await put("tools/ports/th03-native-probe/apply_visual_effects.py", "# patch the core");
    await put("ports/th03/runtime.cpp", "// unpublished test game source changes");
    const th03Head = commit();
    assert.deepEqual(th03Only(th03Head),expected);
    const unpublished = plan(th03Head, th03Base);
    assert.deepEqual(unpublished.updates, [], 'an existing unpublished test game does not enter a deployed-site update');
    assert.deepEqual(unpublished.deferredUpdates, [{game:'th03',reason:'unpublished game requires approved resource metadata'}]);
    const hosted = JSON.parse(execFileSync(process.execPath, [script, th03Base, th03Head,
      resolve(root, 'deployed-site.json'), resolve(root, 'deployed-release.json'), '', 'th03'], {encoding:'utf8'}));
    assert.equal(hosted.hostedAddition, 'th03');
    assert.deepEqual(hosted.updates, [{game:'th03', rebuild:true, resources:true, testOnly:true, newGame:true, managedImport:false}]);
    assert.throws(() => execFileSync(process.execPath, [script, th03Base, th03Head,
      resolve(root, 'deployed-site.json'), resolve(root, 'deployed-release.json'), '', 'th08'], {stdio:'pipe'}),
      'hosted maintenance cannot add an already published game');
    await put("common/contracts/th03/story-languages.mjs", "// TH03 metadata");
    const metadata = commit();
    assert.deepEqual(JSON.parse(execFileSync(process.execPath, [script, git("rev-parse", metadata + "^"), metadata], {encoding: "utf8"}))
      .updates.map(({game})=>game),["th03"]);
  } finally {await rm(root, {recursive: true, force: true});}
});

test("runtime source plan", async () => {
// Local build-plan acceptance with synthetic source/SDK markers. No compiler or
// game data is executed. Covers all registered normal/multiplayer source owners.









const root = await mkdtemp(resolve(tmpdir(), "eagler-runtime-plans-"));
async function put(path, text = "fixture") {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}
try {
  const web = resolve(root, "launcher/web");
  await mkdir(web, { recursive: true });
  await put(resolve(root, "tools/ports/workspace.json"), JSON.stringify({ schema: "eagler-touhou/workspace-layout/1",
    repositories: { ...WORKSPACE_REPOSITORIES, launcher: "launcher/web" } }));
  const layout = loadSourceLayout(web, { environment: {} }), config = await loadRuntimeBuildConfig();
  const sdk = resolve(root, "sdk with spaces");
  await put(resolve(sdk, "install/emscripten/emcc.py"));
  await put(resolve(sdk, "install/emscripten/emscripten-version.txt"), "6.0.9-git\n");
  await put(resolve(sdk, "install/emscripten/cmake/Modules/Platform/Emscripten.cmake"));
  await put(resolve(layout.path("common"), "include/eagler/input/DialogueGesture.hpp"));
  await put(resolve(layout.path("common"), "include/eagler/audio/WebSfx.hpp"));
  await put(resolve(layout.path("common"), "include/eagler/netplay/SessionChannel.hpp"));
  await put(resolve(layout.path("common"), "include/eagler/text/RuntimeFontRaster.hpp"));
  await put(resolve(layout.path("common"), "include/eagler/thprac/PracticeSpeed.hpp"));
  await put(resolve(layout.path("dependencies"), "unifont-15.1.05/unifont-15.1.05.otf"));
  const context = { layout, config, environment: {} };
  const plans = [];
  for (const [game, entry] of Object.entries(config.games)) {
    for (const [variant, definition] of Object.entries(entry.variants)) {
      if (!["normal", "multiplayer"].includes(variant)) continue;
      const source = layout.path(variant === 'normal' || definition.sameSourceAs === 'normal'
        ? entry.workspaceRepository : definition.workspaceRepository);
      const recipe = { ...entry.sourceBuild, ...definition.sourceBuild };
      if (!recipe.kind) {
        // Prebuilt-only products do not yet declare a source builder.
        await assert.rejects(() => planRuntimeSourceBuild({ game, variant, emsdk: sdk }, context),
          /source build is not declared/);
        continue;
      }
      await put(resolve(source, recipe.kind === "cmake" ? "CMakeLists.txt" : recipe.build[0]));
      for(const input of recipe.commonInputs??[])await put(resolve(layout.path("common"),input));
      for (const input of recipe.workspaceInputs ?? []) {
        const launcher = input.startsWith('launcher/');
        const marker = launcher ? resolve(web, input.slice('launcher/'.length)) : resolve(root, input);
        await rm(marker, {force: true});
        await assert.rejects(() => planRuntimeSourceBuild({game, variant, emsdk: sdk}, context), launcher ? /launcher dependency/ : /workspace dependency/);
        await put(marker);
      }
      if(recipe.commonMarker)await put(resolve(layout.path("common"),recipe.commonMarker));
      const before = await readdir(source);
      const plan = await planRuntimeSourceBuild({ game, variant, emsdk: sdk }, context);
      assert.deepEqual(await readdir(source), before, "planning must not create build output");
      assert.equal(plan.common, layout.path("common"), "a monorepo resolves its declared common directory");
      if (recipe.kind === 'managed-import') {
        assert.equal(plan.toolchain.kind, 'managed-import');
        assert.equal(plan.steps[0].args[0], resolve(source, recipe.build[0]));
        plans.push(plan);
        continue;
      }
      assert.equal(plan.environment.EMSDK, sdk);
      assert.equal(plan.environment.TH09_EMSDK, sdk);
      assert.equal(plan.environment.TH15_EMSDK, sdk);
      assert.equal(plan.environment.EM_CONFIG, resolve(sdk, ".emscripten"));
      assert.equal(plan.toolchain.version, "6.0.9-git");
      assert.equal(plan.steps[0].cwd, source);
      if (recipe.kind === "cmake") {
        assert(plan.steps[0].args.includes("-DTH_EXTERNAL_ASSETS=ON"));
        assert(plan.steps[0].args.includes(`-DEAGLER_COMMON_ROOT=${layout.path("common")}`));
        assert(plan.steps[0].args.includes(`-B`));
      } else assert.equal(plan.steps[0].args[0], resolve(source, recipe.build[0]));
      plans.push(plan);
    }
  }
  await assert.rejects(planRuntimeSourceBuild({game: 'th10', variant: 'multiplayer', emsdk: sdk,
    source: layout.path('th10')}, context), /requires declared source/);
  const th16 = plans.find(plan => plan.game === "th16");
  assert.equal(th16.variant, "normal");
  assert.equal(th16.source, layout.path("th16"));
  assert.equal(th16.steps[0].args[0], resolve(layout.path("th16"), "portable/build.mjs"));
  const th13 = plans.find(plan => plan.game === 'th13');
  assert.equal(th13.variant, 'normal');
  assert.equal(th13.source, layout.path('th13'));
  assert.equal(th13.steps[0].cwd, layout.path('th13'));
  assert.equal(th13.steps[0].args[0], resolve(layout.path('th13'), 'portable/build-eagler.mjs'));
  const th19 = plans.filter(plan => plan.game === "th19");
  assert.deepEqual(th19.map(plan => plan.variant), ["normal", "multiplayer"]);
  assert(th19.every(plan => plan.source === layout.path("th19")));
  assert(th19[1].steps[0].args.includes("--multiplayer"));
  const th12mp = plans.find(plan => plan.game === 'th12' && plan.variant === 'multiplayer');
  assert.equal(th12mp.source, layout.path('th12mp'));
  assert.equal(th12mp.features.thprac, false);
  assert.equal(plans.find(plan=>plan.game==='th12').source,layout.path('th12'));
  assert.equal(plans.find(plan => plan.game === "th10" && plan.variant === "multiplayer").source, layout.path("th10mp"));
  assert(plans.find(plan => plan.game === "th11" && plan.variant === "multiplayer").steps[0].args.includes("--multiplayer"));
  const th15 = plans.find(plan => plan.game === "th15" && plan.variant === "multiplayer");
  assert.equal(th15.source, layout.path("th15mp"));
  assert(th15.steps[0].args.includes("--multiplayer"));
  const th17 = plans.filter(plan => plan.game === "th17");
  assert.equal(th17.find(plan => plan.variant === "normal").source, layout.path("th17"));
  assert.equal(th17.find(plan => plan.variant === "multiplayer").source, layout.path("th17mp"));
  assert.notEqual(th17[0].source, th17[1].source);
  assert.equal(th15.environment.EAGLER_COMMON_NETPLAY_ROOT, layout.path("common"));
  const th20 = plans.find(plan => plan.game === "th20");
  assert.equal(th20.features.thcrap, false);
  assert.equal(th20.features.thprac, false);
  const pinned = resolve(layout.path("th09"), "third_party/eagler-common");
  await put(resolve(pinned, "include/eagler/input/DialogueGesture.hpp"));
  assert.equal((await planRuntimeSourceBuild({ game: "th09", emsdk: sdk }, context)).common, layout.path("common"),
    "a stale per-title copy must not override the single workspace common source");
  const overridden = await planRuntimeSourceBuild({ game: "th09", emsdk: sdk, common: layout.path("common"), jobs: 2, python: "custom-python" }, context);
  assert.equal(overridden.common, layout.path("common"));
  assert.equal(overridden.environment.TH_PYTHON, "custom-python");
  assert.equal(overridden.environment.TH_BUILD_JOBS, "2");
  const incompleteCommon=resolve(root,"incomplete-font-common");
  await put(resolve(incompleteCommon,"include/eagler/input/DialogueGesture.hpp"));
  await assert.rejects(()=>planRuntimeSourceBuild({game:"th15",emsdk:sdk,common:incompleteCommon},context),/RuntimeFontRaster.hpp/);
  await put(resolve(incompleteCommon,"include/eagler/text/RuntimeFontRaster.hpp"));
  await assert.rejects(()=>planRuntimeSourceBuild({game:"th13",emsdk:sdk,common:incompleteCommon},context),/BrowserGamepad.hpp/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th09", emsdk: resolve(root, "missing-sdk") }, context), /Emscripten compiler not found/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th09" }, context), /specify --emsdk/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th09", emsdk: sdk, emscriptenVersion: "6.0.5" }, context), /version mismatch/);
  for (const version of ['6.0.9', '6.0.9-git', '"6.0.9"', '"6.0.9-git"']) {
    await put(resolve(sdk, "install/emscripten/emscripten-version.txt"), version+'\n');
    const plan=await planRuntimeSourceBuild({game:"th09",emsdk:sdk,emscriptenVersion:"6.0.9"},context);
    assert.equal(plan.toolchain.version, version.replaceAll('"',''));
    await assert.rejects(()=>planRuntimeSourceBuild({game:"th09",emsdk:sdk,emscriptenVersion:"6.0.8"},context),/version mismatch/);
  }
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th09", emsdk: sdk, common: resolve(root, "missing-common") }, context), /common dependency is missing/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th15", variant: "multiplayer", emsdk: sdk, thprac: true }, context), /fixed to false/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th09", emsdk: sdk, jobs: 0 }, context), /jobs must be/);
  await assert.rejects(() => planRuntimeSourceBuild({ game: "th20", variant: "multiplayer", emsdk: sdk }, context), /unknown Runtime build/);
} finally {
  assert.equal(dirname(root), resolve(tmpdir()));
  await rm(root, { recursive: true, force: true });
}
console.log("Runtime source plans: PASS (registered variants, shared dependencies, explicit tools, invalid inputs)");
});
