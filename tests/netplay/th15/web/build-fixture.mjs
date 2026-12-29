// node tests/netplay/th15/web/build-fixture.mjs spectator-stage|ending-lifecycle
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {webRoomHudBuild} from '../../../../common/tools/web-room-hud.mjs';
import {compile, netplay, productionObjects} from './compile.mjs';
import {buildRoot, root} from './paths.mjs';

const scenario = process.argv[2];
if (!['spectator-stage', 'ending-lifecycle'].includes(scenario))
    throw Error('Expected spectator-stage or ending-lifecycle');
const fixture = resolve(import.meta.dirname, scenario + '.cpp');
const dir = resolve(buildRoot, scenario);
const {build, objects} = productionObjects(p => p !== 'web/cpp/sdl/BrowserRuntime.cpp');
if (build.kind !== 'th15-sdl3-application-release') throw Error('Build with --multiplayer --release first');
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [source, expected] of Object.entries({...build.sources, ...build.headers})) {
    if (hash(resolve(root,source)) !== expected) throw Error('Rebuild changed source: ' + source);
}
if (hash(resolve(buildRoot,'th15.wasm')) !== build.sha256) throw Error('Unexpected production WASM');
const hud = webRoomHudBuild(netplay, buildRoot);
mkdirSync(dir,{recursive:true});
compile(resolve(dir,'th15.mjs'), [
    ...hud.flags, '-DIMGUI_DISABLE_WIN32_FUNCTIONS', '-I' + hud.imgui,
    '--use-port=sdl3', '--use-port=sdl3_ttf', '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
    '-sENVIRONMENT=web,worker', '-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=1048576',
    '-sINITIAL_MEMORY=134217728', '-sMAXIMUM_MEMORY=1073741824', '-sFILESYSTEM=1', '-lidbfs.js',
    '-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,HEAP32,HEAPU32', '-sINVOKE_RUN=0', '-sEXIT_RUNTIME=0',
    '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2', '-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0',
    '-sEXPORTED_FUNCTIONS=_malloc,_free', ...objects, fixture,
]);
const manifest = {
    schema:'eagler-th15-' + scenario + '-fixture/1', game:'th15', variant:'multiplayer',
    privateSpectatorFixture:scenario === 'spectator-stage', builtAt:new Date().toISOString(),
    productionWasm:build.sha256, productionBuiltAt:build.builtAt,
    productionLoaderSha256:hash(resolve(buildRoot,'th15.mjs')),
    sha256:hash(resolve(dir,'th15.wasm')), loaderSha256:hash(resolve(dir,'th15.mjs')),
    fixtureSourceSha256:hash(fixture), commonDependency:netplay,
    commonProtocolSha256:hash(resolve(netplay,'include/eagler/netplay/SpectatorStageProtocol.hpp')),
};
writeFileSync(resolve(dir,'build.json'),JSON.stringify(manifest,null,2) + '\n');
console.log(JSON.stringify(manifest));
