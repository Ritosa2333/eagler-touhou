import {test} from 'vitest';
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile, readFile, readdir, copyFile } from "node:fs/promises";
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

test('historical content declarations resolve format dependencies from the requested revision', async () => {
  const root=await mkdtemp(resolve(tmpdir(),'eagler-content-history-'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  const put=async(path,content)=>{await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),content);};
  const commit=()=>{git('add','.');git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','fixture');return git('rev-parse','HEAD');};
  try {
    git('init','-q');await put('common/contracts/product-catalog.mjs','export const PRODUCT_GAMES={};');
    await put('launcher/lib/content-definition.mjs','export const PRODUCT_CONTENT={legacy:true};');
    const legacy=commit();assert.deepEqual(await contentAtRevision(git,legacy),{legacy:true});
    await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="first";');
    await put('launcher/lib/content-definition.mjs','import {RESOURCE_LAYOUT} from "./contracts/th075-content.mjs";export const PRODUCT_CONTENT={th075:{dataLayout:RESOURCE_LAYOUT}};');
    const first=commit();await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="second";');
    const second=commit();await put('common/formats/th075-content.mjs','export const RESOURCE_LAYOUT="uncommitted";');
    assert.equal((await contentAtRevision(git,first)).th075.dataLayout,'first');
    assert.equal((await contentAtRevision(git,second)).th075.dataLayout,'second');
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
    // The release planner checks out launcher and contracts without game sources.
    for (const path of ['launcher/scripts', 'launcher/lib', 'common/contracts']) await mkdir(resolve(root,path), {recursive:true});
    for (const path of ['launcher/scripts/build-runtime-candidate.mjs', 'launcher/lib/pc98-candidate-inputs.mjs', 'common/contracts/product-catalog.mjs'])
      await copyFile(new URL('../../'+path,import.meta.url),resolve(root,path));
    const plan = resolve(root, 'plan.json');
    await writeFile(plan, JSON.stringify({updates:[{game:'th06'}, {game:'th07'}, {game:'th10'}, {game:'thsss'}]}));
    assert.deepEqual(JSON.parse(execFileSync(process.execPath,[script,'--missing',plan],{encoding:'utf8'})),[]);
    assert.ok(JSON.parse(execFileSync(process.execPath,[script,'--list'],{encoding:'utf8'})).includes('th20'));
  } finally {await rm(root,{recursive:true,force:true});}
});

test('Runtime cache reuses frontend-only changes and invalidates native inputs and production base', async () => {
  const root = await mkdtemp(resolve(tmpdir(),'eagler-runtime-key-'));
  const git = (...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  const put = async(path,value)=>{await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),value);};
  const commit = ()=>{git('add','.');git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','fixture');return git('rev-parse','HEAD');};
  const plan = ()=>({head:git('rev-parse','HEAD'),baseReleaseId:'sha256-'+'a'.repeat(64),updates:[{game:'th06',rebuild:true}]});
  try {
    git('init','-q');await put('ports/th06/game.cpp','native');await put('common/shared.hpp','shared');
    await put('launcher/scripts/build-runtime-candidate.mjs', 'import "../lib/compiler.mjs";');
    await put('launcher/lib/compiler.mjs', 'export const compiler = 1;');commit();
    const original=runtimeBuildInputKey(root,'th06',plan());
    assert.match(original, /^launcher-runtime-v2-th06-[a-f0-9]{64}$/, 'release receiver envelope');
    const probe = 'tools/ports/th03-native-probe/visual.cpp';
    const pc98=runtimeBuildInputKey(root,'th03',plan());
    await put(probe,'changed');commit();
    assert.notEqual(runtimeBuildInputKey(root,'th03',plan()),pc98);
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    await put('launcher/app/components/Card.tsx','frontend');commit();
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    for (const path of ['launcher/scripts/plan-runtime-updates.mjs', 'launcher/lib/publication.mjs',
      '.github/workflows/launcher-deploy.yml', 'tools/ci/publication-test.py', 'ports/th03/game.cpp',
      'common/tests/fixtures/include/netplay/NetplayProtocolConfig.hpp', 'common/tests/consumer-contract.py',
      'common/pc98/rollback-client.test.mjs', 'common/pc98/test-practice-result.py', 'tools/build/compiler-arguments.test.mjs', 'tools/testing/cli-options.mjs',
      'ports/th06/tests/only.cpp', 'ports/th06/docs/usage.txt', 'common/README.md']) {
      await put(path, 'publication or another title');commit();
      assert.equal(runtimeBuildInputKey(root,'th06',plan()),original, path);
    }
    await put('common/tests/untracked.py','local check');
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    await put('common/tests/consumer-contract.py','local check');
    assert.equal(runtimeBuildInputKey(root,'th06',plan()),original);
    await put('launcher/lib/compiler.mjs', 'export const compiler = 2;');commit();
    const compiler = runtimeBuildInputKey(root,'th06',plan());assert.notEqual(compiler,original);
    assert.notEqual(runtimeBuildInputKey(root,'th06',plan(),'different-sdk'),compiler);
    await put('ports/th06/game.cpp','native changed');
    assert.throws(()=>runtimeBuildInputKey(root,'th06',plan()),/clean source/);
    commit();const native=runtimeBuildInputKey(root,'th06',plan());assert.notEqual(native,original);
    await put('common/shared.hpp','shared changed');commit();assert.notEqual(runtimeBuildInputKey(root,'th06',plan()),native);
    assert.notEqual(runtimeBuildInputKey(root,'th06',{...plan(),baseReleaseId:'sha256-'+'b'.repeat(64)}),runtimeBuildInputKey(root,'th06',plan()));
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
      th08: {workspaceRepository: "port", sourceBuild: {commonInputs: ['formats/fixture.mjs']}, variants: {normal: {}}},
      th03: {workspaceRepository:"classic",variants:{normal:{},multiplayer:{}}},
      th10: {workspaceRepository: "alignment", variants: {normal: {}}},
    }}));
    await put("launcher/config/workspace.json", JSON.stringify({repositories: {port: "ports/th08", alignment: "ports/th10", classic:"ports/th03"}}));
    const product = {features: {languages: false}, runtime: './runtime/th08/th08.html',
      replay: {extensions: ['rpy']},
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
    await put("common/include/shared-b.hpp", '// shared before');
    await put("common/formats/fixture.mjs", "// codec before");
    await mkdir(resolve(root, "launcher/scripts"), {recursive: true});
    const script = resolve(root, "launcher/scripts/plan-runtime-updates.mjs");
    await copyFile(new URL("../scripts/plan-runtime-updates.mjs", import.meta.url), script);
    await mkdir(resolve(root, 'tools/build'), {recursive:true});
    await copyFile(new URL('../../tools/build/runtime-inputs.mjs', import.meta.url), resolve(root,'tools/build/runtime-inputs.mjs'));
    await copyFile(new URL('../scripts/import-release-content.mjs', import.meta.url), resolve(root,'launcher/scripts/import-release-content.mjs'));
    const base = commit();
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
    await put('common/tests/consumer-contract.py', '# no release');
    await put('ports/th08/input.test.mjs', '// no release');
    assert.deepEqual(plan(commit()).updates, [], 'tests do not create a release');
    await put("common/browser/unreferenced.mjs", '// unused helper');
    assert.deepEqual(plan(commit()).updates, [], 'unconsumed shared helpers do not rebuild games');
    await put("common/include/shared-b.hpp", '// shared after');
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game: 'th08', rebuild: true, resources: false}], 'shared headers rebuild their transitive consumers');
    await put("common/include/shared-b.hpp", '// shared before');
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
    product.practiceUI = 'browser';
    product.practiceTouchHelp = 'help.practice';
    product.replay.inspectOnDemand = true;
    await putProduct();
    assert.deepEqual(plan(commit()).updates, [], 'practice UI and lazy replay inspection reuse installed files');
    product.replay = {prefix:'th08', extensions:['rep'], naming:'filename', mount:'/replay'};
    await putProduct();
    await put('ports/th08/replay.mjs', '// export player replays');
    assert.deepEqual(plan(commit()).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game:'th08', rebuild:true, resources:false}], 'changing replay export rebuilds the program without migrating DATA');
    git('rm', 'ports/th08/replay.mjs');
    product.support = {portCredit: {project: 'th98port', url: 'https://example.org/', notice: 'Credit'},
      sourceRepository: 'https://example.org/source', credit: 'Author', adaptationNotice: 'Port'};
    await putProduct();
    assert.deepEqual(plan(commit()).updates, [], 'game detail credits do not migrate installed files');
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
    const nextConfig=JSON.parse(git('show','HEAD:launcher/config/runtime-builds.json'));
    nextConfig.games.th143={workspaceRepository:'port',variants:{normal:{}}};
    await put('launcher/config/runtime-builds.json',JSON.stringify(nextConfig));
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

    // A hosted solo beta gains a separate program without changing its installed DATA.
    const solo = {testOnly:true, runtime:'./runtime/th16/th16.html', package:{musicMounts:{ogg:'/bgm-ogg'}}};
    products.th16 = solo;
    nextConfig.games.th16 = {workspaceRepository:'port', variants:{normal:{}}};
    await put('launcher/config/runtime-builds.json', JSON.stringify(nextConfig));
    importContent.th16 = {dataLayout:'layout16', files:['th16.dat']};
    await put('launcher/lib/content-definition.mjs', `export const PRODUCT_CONTENT=${JSON.stringify(importContent)};`);
    await putProduct();
    games.th16 = {runtime:'runtime/th16/current/th16.html?hosted=1', gameData:{layout:'layout16'},
      package:{descriptor:'th16.package.json'}};
    await put('deployed-site.json', JSON.stringify({games}));
    const files = JSON.parse(await readFile(resolve(root, 'deployed-release.json'), 'utf8')).files;
    files.push({path:'runtime/th16/current/th16.html'}, {path:'th16.package.json'});
    await put('deployed-release.json', JSON.stringify({files}));
    const soloBase = commit();
    nextConfig.games.th16.variants.multiplayer = {};
    await put('launcher/config/runtime-builds.json', JSON.stringify(nextConfig));
    Object.assign(solo, {multiplayerRuntime:'./runtime/th16/multiplayer/th16.html', multiplayerRuntimeAssets:['th16.html'],
      multiplayer:{spectator:true}, renderScales:[2,1]});
    await putProduct();
    const multiplayerHead = commit();
    assert.deepEqual(plan(multiplayerHead, soloBase).updates, [
      {game:'th16', rebuild:true, resources:false, testOnly:true, newGame:false, managedImport:false},
    ]);
    const needsResources = head => plan(head, soloBase).updates.find(update => update.game === 'th16').resources;
    games.th16.gameData.layout = 'different';
    await put('deployed-site.json', JSON.stringify({games}));
    assert.equal(needsResources(multiplayerHead), true, 'different published DATA cannot be reused');
    games.th16.gameData.layout = 'layout16';
    await put('deployed-site.json', JSON.stringify({games}));
    solo.package.musicMounts.ogg = '/other';
    await putProduct();
    assert.equal(needsResources(commit()), true, 'adding the program does not mask a music mount change');

    const textureGames = ['th12', 'th13'];
    const workspace = JSON.parse(await readFile(resolve(root, 'launcher/config/workspace.json'), 'utf8'));
    for (const game of textureGames) {
      const runtime = `runtime/${game}/current/${game}.html`;
      const multiplayerRuntime = `runtime/${game}/multiplayer/current/${game}.html`;
      const descriptor = `${game}.package.json`;
      games[game] = {runtime, multiplayerRuntime, package: {descriptor}, gameData: {layout: game}};
      files.push({path: runtime}, {path: multiplayerRuntime}, {path: descriptor});
      products[game] = {features: {languages: true}, runtime, multiplayerRuntime};
      importContent[game] = {dataLayout: game, files: [`${game}.data`]};
      nextConfig.games[game] = {workspaceRepository: game, variants: {normal: {}, multiplayer: {}}};
      workspace.repositories[game] = `ports/${game}`;
    }
    await put('deployed-site.json', JSON.stringify({games}));
    await put('deployed-release.json', JSON.stringify({files}));
    await putProduct();
    await put('launcher/lib/content-definition.mjs', `export const PRODUCT_CONTENT=${JSON.stringify(importContent)};`);
    await put('launcher/config/runtime-builds.json', JSON.stringify(nextConfig));
    await put('launcher/config/workspace.json', JSON.stringify(workspace));
    const compilerBase = commit();
    await put('launcher/scripts/th12-language-textures.py', '# sprite composition');
    const textures = commit();
    const fullBuild = JSON.parse(execFileSync(process.execPath, [script, compilerBase, textures]));
    assert.deepEqual(fullBuild.updates.filter(entry => entry.resources).map(entry => entry.game), textureGames);
    await put('launcher/server/thcrap-compiler.mjs', '// static language overlay');
    await put('launcher/server/th12-thcrap-compiler.mjs', '// shared texture compiler');
    const compilerHead = commit();
    const manifests = [resolve(root, 'deployed-site.json'), resolve(root, 'deployed-release.json')];
    const result = await promisify(execFile)(process.execPath, [script, compilerBase, compilerHead, ...manifests]);
    assert.deepEqual(JSON.parse(result.stdout).updates, [], 'the compiler does not replace accepted static packs');
    assert.match(result.stderr, /language packs.*separately/i);
    assert.throws(() => execFileSync(process.execPath, [script, compilerBase, compilerHead, ...manifests, '', 'th03'], {stdio: 'pipe'}),
      /unrelated game change/);
    const requiresResources = head => plan(head, compilerBase).updates.find(update => update.game === 'th12').resources;
    for (const missing of [games.th12.package.descriptor, games.th12.multiplayerRuntime]) {
      await put('deployed-release.json', JSON.stringify({files: files.filter(file => file.path !== missing)}));
      assert.equal(requiresResources(compilerHead), true, missing);
    }
    await put('deployed-release.json', JSON.stringify({files}));
    games.th12.gameData.layout = 'different';
    await put('deployed-site.json', JSON.stringify({games}));
    assert.equal(requiresResources(compilerHead), true, 'the published DATA layout must match the source');
    games.th12.gameData.layout = importContent.th12.dataLayout;
    await put('deployed-site.json', JSON.stringify({games}));
    await put('ports/th12/runtime.cpp', '// program change');
    assert.deepEqual(plan(commit(), compilerBase).updates.map(({game, rebuild, resources}) => ({game, rebuild, resources})),
      [{game: 'th12', rebuild: true, resources: false}]);
    await put('launcher/server/th12-assets.mjs', '// title-specific preparer');
    assert.equal(requiresResources(commit()), true, 'a compiler change cannot mask a title-specific resource change');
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
  await put(resolve(root, "config/workspace.json"), JSON.stringify({ schema: "eagler-touhou/workspace-layout/1",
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
      const source = layout.path(definition.workspaceRepository ?? entry.workspaceRepository);
      const recipe = { ...entry.sourceBuild, ...definition.sourceBuild };
      if (!recipe.kind) {
        // Prebuilt-only products do not yet declare a source builder.
        await assert.rejects(() => planRuntimeSourceBuild({ game, variant, emsdk: sdk }, context),
          /source build is not declared/);
        continue;
      }
      await put(resolve(source, recipe.kind === "cmake" ? "CMakeLists.txt" : recipe.build[0]));
      for(const input of recipe.commonInputs??[])await put(resolve(layout.path("common"),input));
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
  const th16 = plans.filter(plan => plan.game === "th16");
  assert.deepEqual(th16.map(plan => [plan.variant, plan.owner, plan.source, plan.features.thprac]), [
    ["normal", "th16", resolve(root, "ports/th16"), true],
    ["multiplayer", "th16mp", resolve(root, "ports/th16-mp"), false],
  ]);
  for (const plan of th16) assert.deepEqual(plan.steps[0].args, [resolve(plan.source, "portable/build.mjs")]);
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
