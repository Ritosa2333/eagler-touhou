import {commonInclude, commonRoot} from './common-root.mjs';
import {createObjectCompiler} from '../../../tools/build/object-compiler.mjs';
import {printingRuntimeInputs, printRuntimeInputs, headerInputs} from '../../../tools/build/runtime-inputs.mjs';
import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const catalog = resolve(commonRoot, 'contracts/product-catalog.mjs');
const {sdlProgramFiles} = await import(pathToFileURL(catalog).href);
const builtAt = new Date().toISOString();
const workspace=resolve(fileURLToPath(new URL('../',import.meta.url))),game='th10',root=resolve(workspace,'web');
const presentationLab=process.argv.includes('--presentation-lab'),multiplayer=process.argv.includes('--multiplayer'),printPlan=(process.argv.includes('--print-plan')||printingRuntimeInputs);
const fixtures=process.argv.includes('--multiplayer-fixtures');
const foreignTitle=process.argv.some(value=>/^--th[0-9]+$/.test(value)&&value!==`--${game}`);
if(fixtures&&(!multiplayer||foreignTitle))throw Error('TH10 fixture builds require --multiplayer and the th10 target.');
if(foreignTitle)throw Error('This build entry supports th10 only.');
if(presentationLab&&multiplayer)throw Error('Presentation Lab and multiplayer are separate build variants.');
const profile=fixtures?'multiplayer-fixtures':multiplayer?'multiplayer':presentationLab?'presentation-lab':'sdl3',out=resolve(root,process.env.TH10_OUTPUT??('artifacts/'+profile));
if(!printPlan)mkdirSync(out,{recursive:true});
const sdk=process.env.EMSDK??(existsSync(resolve(workspace,'tools/emsdk'))?resolve(workspace,'tools/emsdk'):resolve(workspace,'../toolchains/emsdk'));
const emcc=[resolve(sdk,'install/emscripten/emcc.py'),resolve(sdk,'upstream/emscripten/emcc.py')].find(existsSync);
if(!emcc&&!printPlan)throw Error('Set EMSDK to an installed Emscripten SDK; see docs/design/delivery.md.');
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES??'4'};
const python=process.env.TH_PYTHON??'python';
const thcrap=process.env.TH_ENABLE_THCRAP!=='0';
const thprac=process.env.TH_ENABLE_THPRAC==='1'||process.argv.includes('--thprac');
const imgui=resolve(commonRoot,'third_party/imgui');
const common=['-O2','-g0','-fno-strict-aliasing','-ffp-contract=off','-DTH_SDL3=1','-DTH_NATIVE_PLATFORM=1','-DIMGUI_DISABLE_WIN32_FUNCTIONS','--use-port=sdl3','--use-port=sdl3_ttf','-I'+resolve(workspace,'portable/sdl'),'-I'+imgui,...(thcrap?['-DTH_ENABLE_THCRAP=1']:[]),...(thprac?['-DTH_ENABLE_THPRAC=1']:[])];
common.push('-I'+commonInclude);
const diagnostic = presentationLab
  ? (await import('../../../tests/th10/presentation-lab/instrumentation.mjs')).instrumentation(workspace)
  : null;
if (diagnostic) common.push(...diagnostic.flags);
const excluded = new Set(['LegacyBridge.cpp','LegacyCallbacks.cpp','Exports.cpp','Freestanding.cpp',thcrap?'LocalizationStub.cpp':'Localization.cpp']);
const sources=readdirSync(resolve(root,'cpp/game')).filter(n=>n.endsWith('.cpp')&&!excluded.has(n)).map(n=>'cpp/game/'+n);
const hud=webRoomHudBuild(commonRoot,out);
const roomHudInputs = multiplayer ? hud.inputs : [];
sources.push(...readdirSync(resolve(root,'cpp/platform')).filter(n=>n.endsWith('.cpp')&&!(multiplayer&&n==='WorldPlayer.cpp')).map(n=>'cpp/platform/'+n));
sources.push(...readdirSync(resolve(root,'cpp/sdl')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/sdl/'+n));
if(multiplayer){
 common.push('-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1','-DTH_ENABLE_NETPLAY=1','-I'+resolve(root,'cpp/multiplayer'));
 sources.push(...readdirSync(resolve(root,'cpp/multiplayer')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/multiplayer/'+n));
 sources.push(relative(root,resolve(commonRoot,'platform/web/netplay/BrowserPeerTransport.cpp')).replaceAll('\\','/'),...['NetplayProtocol','NetplayCore','NetplaySession','SessionChannel','InputReplay','RollbackJournal'].map(n=>relative(root,resolve(commonRoot,'core/netplay',n+'.cpp')).replaceAll('\\','/')));
 common.push(...hud.flags);
 sources.push(...hud.sources);
}
sources.push(...hud.imguiSources);
for(const source of ['cpp/game/PracticeConfig.cpp','cpp/game/PracticeRuntime.cpp','cpp/sdl/ThpracUi.cpp'])
 if(!sources.includes(source))sources.push(source);
const shared = resolve(workspace, 'portable/sdl');
const renderer = resolve(shared, 'Renderer.cpp');
const flags = [...common, '-std=c++17', '-fno-exceptions', '-fno-rtti'];
const linkFlags = multiplayer ? ['-lwebsocket'] : [];
// Test fixture setup is linked only into a diagnostic binary in a separate
// output directory. No fixture mutation exports enter the normal MP Runtime.
const fixture = fixtures
  ? (await import('../../../tests/runtime/multiplayer-fixtures.mjs')).multiplayerFixtures(game)
  : null;
if (fixture) sources.push(fixture.source);
if (diagnostic) sources.push(...diagnostic.sources);
const headers = [
  ...headerInputs(commonInclude, resolve(commonRoot, 'browser'), imgui, shared,
    resolve(workspace, 'portable/numeric'), resolve(workspace, 'portable/input')),
  ...headerInputs(resolve(root, 'cpp')).filter(path =>
    multiplayer || !relative(root, path).replaceAll('\\', '/').startsWith('cpp/multiplayer/')),
  ...(multiplayer ? headerInputs(hud.overlay) : []),
];
const soft = resolve(root, 'cpp/rebuild/third_party/softfloat.c');
const units = [...sources, renderer, soft];
await printRuntimeInputs({workspace, root, sources: units, headers: [catalog, ...diagnostic?.inputs ?? [], ...headers, ...roomHudInputs], flags});
if(printPlan){console.log(JSON.stringify({game,profile,variant:multiplayer?'multiplayer':'normal',outputDirectory:out,flags,linkFlags,sources},null,2));process.exit(0);}
const inputs = [import.meta.filename, catalog, resolve(workspace, 'portable/common-root.mjs'),
  resolve(workspace, 'portable', game + '-services.json'),
  resolve(workspace, '../../tools/build/runtime-inputs.mjs'), ...roomHudInputs];
// The fixture lives outside the production source roots. Keep its source
// and the selecting module in this diagnostic build's identity.
if (fixture) inputs.push(fixture.source, resolve(workspace, '../../tests/runtime/multiplayer-fixtures.mjs'));
if (diagnostic) {
  inputs.push(...diagnostic.inputs, ...diagnostic.sources.map(source => resolve(root, source)));
}
const compileFlags = diagnostic ? [...flags, ...diagnostic.prepare(out, readFileSync)] : flags;
const notice = resolve(root, 'cpp/game/THPRAC-LICENSE.txt');
if (existsSync(notice)) inputs.push(notice);
rmSync(resolve(out, 'build.json'), {force: true});
const compiler = createObjectCompiler({
  workspace, commonRoot, cwd: root, command: [python, emcc], env, responseDirectory: out,
  objects: resolve(out, 'objects'), headers, sources: units, inputs, generated: [hud.header],
});
if (multiplayer) hud.generate();

console.log('Build ' + game + ' C++ / SDL3 / Emscripten');
// Populate SDL's port cache once before parallel translation units use it.
const rendererObject = await compiler.compile(renderer, compileFlags);
const softObject = await compiler.compile(soft, [...common, '-std=c11', '-DSOFTFLOAT_FAST_INT64', '-DINLINE_LEVEL=5']);
const buildJobs = Math.max(1, Math.min(16, Number.parseInt(process.env.TH_BUILD_JOBS, 10) || 4));
const outputs = await compiler.compileAll(sources.map(source => resolve(root, source)), compileFlags, buildJobs);
const program = sdlProgramFiles(game);
const output = resolve(out, program.loader);
const hostImports=[];
const library=resolve(out,'browser-services.js');writeFileSync(library,'addToLibrary({\n'+hostImports.map(i=>`${JSON.stringify(i.name)}: function() { return Module['services'][${JSON.stringify(i.module)}][${JSON.stringify(i.name)}].apply(null, arguments); }`).join(',\n')+'\n});\n');
const inventory = await compiler.link([...flags,...linkFlags,'--emit-symbol-map','--js-library',library,'-sDEFAULT_TO_CXX=1','--no-entry','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576','-sINITIAL_MEMORY=67108864','-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1','-lidbfs.js','-sEXPORTED_RUNTIME_METHODS=FS,IDBFS','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2','-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0',...outputs,rendererObject,softObject,'-o',output]);
const wasm=readFileSync(resolve(out, program.wasm)),module=new WebAssembly.Module(wasm),sha=x=>createHash('sha256').update(x).digest('hex');
const sdkMetadata=resolve(sdk,'touhou-sdk.json');
const toolchain=existsSync(sdkMetadata)?JSON.parse(readFileSync(sdkMetadata)):{emsdkRoot:relative(workspace,sdk).replaceAll('\\','/'),layout:'external'};
const report={builtAt,game,kind:'cpp-sdl3',profile,variant:multiplayer?'multiplayer':'normal',diagnostic:presentationLab,version:'3.5.1-sdl3',features:{thprac,languages:thcrap,focusHitbox:false},...{architecture:{loop:multiplayer?'cpp-rollback-budgeted-recovery-and-phase-preserving-cadence':'cpp-original-cadence-skip-expired-single-tick',audio:'miniaudio-sdl3',renderer:'cpp-gles-semantic-batched',graphicsInterface:'semantic-state-texture-matrix',vertexUpload:'web-bufferData-direct-game-batches-cached-vao',files:'sdl-io-idbfs',fonts:'sdl3-ttf',input:'cpp-sdl',launcher:'eagler-touhou/1'}},sdlVersion:'3.4.2',sources,sourceFiles:inventory,bytes:wasm.length,sha256:sha(wasm),loaderSha256:sha(readFileSync(output)),imports:WebAssembly.Module.imports(module),exports:WebAssembly.Module.exports(module),toolchain};
if(fixtures)report.diagnostic=true;
report.sourceDigest=sha(JSON.stringify(inventory));
report.symbolMap = {file: program.symbols, sha256: sha(readFileSync(resolve(out, program.symbols)))};
writeFileSync(resolve(out,'build.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({game,profile,bytes:wasm.length,sha256:report.sha256,output},null,2));
