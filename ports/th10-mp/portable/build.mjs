import {commonInclude,commonThpracHeaders} from './common-root.mjs';
import {sourceObjectPath} from '../../../tools/build/source-object.mjs';
import {printingRuntimeInputs, printRuntimeInputs, headerInputs} from '../../../tools/build/runtime-inputs.mjs';
const builtAt=new Date().toISOString();
import {spawn} from 'node:child_process';
import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';
import {compilerArguments} from '../../../tools/build/compiler-arguments.mjs';
const compilerArgumentsSource=fileURLToPath(new URL('../../../tools/build/compiler-arguments.mjs',import.meta.url));
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {responseFileContents} from './response-file.mjs';
const workspace=resolve(fileURLToPath(new URL('../',import.meta.url))),game='th10',root=resolve(workspace,'web');
const presentationLab=process.argv.includes('--presentation-lab'),multiplayer=process.argv.includes('--multiplayer'),printPlan=(process.argv.includes('--print-plan')||printingRuntimeInputs);
const fixtures=process.argv.includes('--multiplayer-fixtures');
const foreignTitle=process.argv.some(value=>/^--th[0-9]+$/.test(value)&&value!==`--${game}`);
if(fixtures&&(!multiplayer||foreignTitle))throw Error('TH10 fixture builds require --multiplayer and the th10 target.');
if(foreignTitle)throw Error('This build entry supports th10 only.');
if(presentationLab&&multiplayer)throw Error('Presentation Lab and multiplayer are separate build variants.');
const profile=fixtures?'multiplayer-fixtures':multiplayer?'multiplayer':presentationLab?'presentation-lab':'sdl3',out=resolve(root,process.env.TH10_OUTPUT??('artifacts/'+profile));
if(!printPlan)if(!printingRuntimeInputs)mkdirSync(out,{recursive:true});
const netplayRoot=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'));
const sdk=process.env.EMSDK??(existsSync(resolve(workspace,'tools/emsdk'))?resolve(workspace,'tools/emsdk'):resolve(workspace,'../toolchains/emsdk'));
const emcc=[resolve(sdk,'install/emscripten/emcc.py'),resolve(sdk,'upstream/emscripten/emcc.py')].find(existsSync);
if(!emcc&&!printPlan)throw Error('Set EMSDK to an installed Emscripten SDK; see docs/adaptation/build.md.');
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES??'4'};
const python=process.env.TH_PYTHON??'python';
const run=(args)=>new Promise((done,reject)=>{
 let command=args;
 if(process.platform==='win32'&&args.reduce((length,value)=>length+value.length+3,emcc.length)>20000){
  const contents=responseFileContents(args),id=createHash('sha256').update(contents).digest('hex').slice(0,20);
  const response=resolve(out,'arguments-'+id+'.rsp.utf-8');writeFileSync(response,contents);command=['@'+response];
 }
 const p=spawn(python,[emcc,...command],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='';p.stdout.on('data',x=>{log+=x;process.stdout.write(x);});p.stderr.on('data',x=>{log+=x;process.stderr.write(x);});
 p.on('error',reject);p.on('exit',code=>code?reject(Error('emcc failed '+code+'\n'+log)):done());
});
const thcrap=process.env.TH_ENABLE_THCRAP!=='0';
// Phase A ships the ImGui/thprac infrastructure only. Phase D activates the
// practice runtime/overlay call sites; without the flag every guarded call site
// compiles out and the build is the vanilla baseline.
const thprac=process.env.TH_ENABLE_THPRAC==='1'||process.argv.includes('--thprac');
const imgui=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'),'third_party/imgui');
const wasmExportHeader=resolve(imgui,'../../include/eagler/wasm/Export.hpp');
const compilerHeader=resolve(imgui,'../../include/eagler/compiler/Intrinsics.hpp');
const common=['-O2','-g0','-fno-strict-aliasing','-ffp-contract=off','-DTH_SDL3=1','-DTH_NATIVE_PLATFORM=1','-DIMGUI_DISABLE_WIN32_FUNCTIONS','--use-port=sdl3','--use-port=sdl3_ttf','-I'+resolve(workspace,'portable/sdl'),'-I'+imgui,...(thcrap?['-DTH_ENABLE_THCRAP=1']:[]),...(thprac?['-DTH_ENABLE_THPRAC=1']:[])];
common.push('-I'+commonInclude);
if(presentationLab)common.push('-DTH_PRESENTATION_AUDIT=1');
common.push('-I'+resolve(netplayRoot,'include'));
const excluded=new Set(game==='th10'?['LegacyBridge.cpp','LegacyCallbacks.cpp','Exports.cpp','Freestanding.cpp',thcrap?'LocalizationStub.cpp':'Localization.cpp']:['RuntimeExports.cpp']);
const sources=readdirSync(resolve(root,'cpp/game')).filter(n=>n.endsWith('.cpp')&&!excluded.has(n)).map(n=>'cpp/game/'+n);
const hud=webRoomHudBuild(netplayRoot,out);
const roomHudInputs=multiplayer?[...hud.inputs,...headerInputs(hud.overlay)]:[];
sources.push(...readdirSync(resolve(root,'cpp/platform')).filter(n=>n.endsWith('.cpp')&&!(multiplayer&&n==='WorldPlayer.cpp')).map(n=>'cpp/platform/'+n));
sources.push(...readdirSync(resolve(root,'cpp/sdl')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/sdl/'+n));
if(multiplayer){
 common.push('-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1','-DTH_ENABLE_NETPLAY=1','-I'+resolve(root,'cpp/multiplayer'),'-I'+resolve(netplayRoot,'include'));
 sources.push(...readdirSync(resolve(root,'cpp/multiplayer')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/multiplayer/'+n));
 sources.push(relative(root,resolve(netplayRoot,'platform/web/netplay/BrowserPeerTransport.cpp')).replaceAll('\\','/'),...['NetplayProtocol','NetplayCore','NetplaySession','SessionChannel','InputReplay','RollbackJournal'].map(n=>relative(root,resolve(netplayRoot,'core/netplay',n+'.cpp')).replaceAll('\\','/')));
 common.push(...hud.flags);
 sources.push(...hud.sources);
}
sources.push(...hud.imguiSources);
// Phase C: the practice config/runtime and the thprac overlay. They compile
// alongside Phase A's ImGui translation units (the generated .inc is textually
// included by PracticeRuntime.cpp); the thprac flag below only advertises the
// feature until Phase D wires the overlay into the game loop.
for(const source of ['cpp/game/PracticeConfig.cpp','cpp/game/PracticeRuntime.cpp','cpp/sdl/ThpracUi.cpp'])
 if(!sources.includes(source))sources.push(source);
const shared=resolve(workspace,'portable/sdl'),numeric=resolve(workspace,'portable/numeric'),input=resolve(workspace,'portable/input'),renderer=resolve(shared,'Renderer.cpp');
function headers(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?(e.name==='multiplayer'&&!multiplayer?[]:headers(resolve(dir,e.name))):/\.(h|hpp|inc)$/.test(e.name)?[resolve(dir,e.name)]:[]);}
const flags=[...common,'-std=c++17','-fno-exceptions','-fno-rtti'],linkFlags=multiplayer?['-lwebsocket']:[];
// Test fixture setup is linked only into a diagnostic binary in a separate
// output directory. No fixture mutation exports enter the normal MP Runtime.
if(fixtures)sources.push('../portable/multiplayer/FixtureExports.cpp');
const netplayHeaders=multiplayer?headers(resolve(netplayRoot,'include')):[];
await printRuntimeInputs({workspace,root,sources:[...sources,renderer,resolve(root,game==='th10'?'cpp/rebuild/third_party/softfloat.c':'cpp/third_party/softfloat.c')],headers:[wasmExportHeader,compilerHeader,...roomHudInputs,...netplayHeaders,resolve(imgui,'../../include/eagler/audio/WebSfx.hpp'),...headerInputs(imgui,resolve(root,'cpp'),resolve(workspace,'portable/sdl'),resolve(workspace,'portable/numeric'),resolve(workspace,'portable/input'))],flags});
if(printPlan){console.log(JSON.stringify({game,profile,variant:multiplayer?'multiplayer':'normal',outputDirectory:out,flags,linkFlags,sources},null,2));process.exit(0);}
const capturedInputs=new Map();
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function observed(path){const bytes=readFileSync(path),value=digest(bytes);if(capturedInputs.has(path)&&capturedInputs.get(path)!==value)throw Error('Source changed during build: '+path);capturedInputs.set(path,value);return bytes;}
observed(fileURLToPath(import.meta.url));
observed(resolve(workspace,'portable/response-file.mjs'));
const hudDigest=createHash('sha256');
for(const path of roomHudInputs)hudDigest.update(path).update(observed(path));
const hudKey=hudDigest.digest('hex');
if(multiplayer)hud.generate();
const dialogueHeaders=[resolve(netplayRoot,'include/eagler/input/DialogueGesture.hpp'),resolve(netplayRoot,'include/eagler/audio/WebSfx.hpp')];
const hash=createHash('sha256');for(const path of [wasmExportHeader,compilerHeader,...headers(resolve(root,'cpp')),...headers(imgui),...headers(shared),...headers(numeric),...headers(input),...netplayHeaders,...commonThpracHeaders,...headers(resolve(netplayRoot,'include/eagler/thprac')),...dialogueHeaders].sort())hash.update(path).update(observed(path));
const prefix=JSON.stringify([flags,hash.digest('hex')]);
// Default fixture builds share the multiplayer cache and run sequentially.
// An explicit output directory owns its object cache.
const objects=resolve(process.env.TH10_OUTPUT?out:resolve(root,'artifacts',fixtures?'multiplayer':profile),'objects');if(!printingRuntimeInputs)mkdirSync(objects,{recursive:true});
async function compile(source,c=false){
 const object=sourceObjectPath(objects,workspace,source),inputs=createHash('sha256').update(prefix).update(observed(source));
 if(multiplayer&&hud.sources.includes(source))inputs.update(hudKey);
 if(multiplayer&&source===resolve(hud.overlay,'RoomChat.cpp'))inputs.update(observed(hud.header));
 const key=inputs.digest('hex');
 if(existsSync(object)&&existsSync(object+'.key')&&readFileSync(object+'.key','utf8')===key)return object;
 await run([...(c?[...common,'-std=c11','-DSOFTFLOAT_FAST_INT64','-DINLINE_LEVEL=5']:flags),'-c',source,'-o',object]);writeFileSync(object+'.key',key);return object;
}
console.log('Build '+game+' C++ / SDL3 / Emscripten');
// Populate SDL's port cache once before parallel translation units use it.
const rendererObject=await compile(renderer);
const soft=resolve(root,game==='th10'?'cpp/rebuild/third_party/softfloat.c':'cpp/third_party/softfloat.c'),softObject=await compile(soft,true);
const outputs=new Array(sources.length);let next=0,done=0;
const buildJobs=Math.max(1,Math.min(16,Number.parseInt(process.env.TH_BUILD_JOBS||'4',10)||4));
await Promise.all(Array.from({length:buildJobs},async()=>{while(next<sources.length){const i=next++;outputs[i]=await compile(resolve(root,sources[i]));if(++done%40===0)console.log(done+'/'+sources.length+' translation units');}}));
const output=resolve(out,game+'-sdl.mjs');
const hostImports=[];
const library=resolve(out,'browser-services.js');writeFileSync(library,'addToLibrary({\n'+hostImports.map(i=>`${JSON.stringify(i.name)}: function() { return Module['services'][${JSON.stringify(i.module)}][${JSON.stringify(i.name)}].apply(null, arguments); }`).join(',\n')+'\n});\n');
await run([...flags,...linkFlags,'--emit-symbol-map','--js-library',library,'-sDEFAULT_TO_CXX=1','--no-entry','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576','-sINITIAL_MEMORY=67108864','-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1','-lidbfs.js','-sEXPORTED_RUNTIME_METHODS=FS,IDBFS','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2','-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0',...outputs,rendererObject,softObject,'-o',output]);
const wasm=readFileSync(output.replace('.mjs','.wasm')),module=new WebAssembly.Module(wasm),sha=x=>createHash('sha256').update(x).digest('hex');
const sourceFiles=[...sources.map(p=>resolve(root,p)),wasmExportHeader,compilerHeader,...headers(resolve(root,'cpp')),...headers(imgui),...headers(shared),...headers(numeric),...headers(input),...netplayHeaders,...commonThpracHeaders,...headers(resolve(netplayRoot,'include/eagler/thprac')),...dialogueHeaders,renderer,soft,resolve(workspace,'portable',game+'-services.json'),...(existsSync(resolve(root,'cpp/game/THPRAC-LICENSE.txt'))?[resolve(root,'cpp/game/THPRAC-LICENSE.txt')]:[]),fileURLToPath(import.meta.url),fileURLToPath(new URL('../../../tools/build/source-object.mjs',import.meta.url))].sort();
sourceFiles.push(resolve(workspace,'portable/response-file.mjs'),...roomHudInputs);sourceFiles.sort();
const inventory=Object.fromEntries(sourceFiles.map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(observed(p))]));
for(const [path,expected] of capturedInputs)if(digest(readFileSync(path))!==expected)throw Error('Source changed during compilation; do not publish mixed build: '+path);
const sdkMetadata=resolve(sdk,'touhou-sdk.json');
const toolchain=existsSync(sdkMetadata)?JSON.parse(readFileSync(sdkMetadata)):{emsdkRoot:relative(workspace,sdk).replaceAll('\\','/'),layout:'external'};
const report={builtAt,game,kind:'cpp-sdl3',profile,variant:multiplayer?'multiplayer':'normal',diagnostic:presentationLab,version:game==='th10'?'3.5.1-sdl3':'3.4.0-sdl3',features:{thprac,languages:thcrap,focusHitbox:false},...{architecture:{loop:multiplayer?'cpp-rollback-budgeted-recovery-and-phase-preserving-cadence':'cpp-original-cadence-skip-expired-single-tick',audio:'miniaudio-sdl3',renderer:'cpp-gles-semantic-batched',graphicsInterface:'semantic-state-texture-matrix',vertexUpload:'web-bufferData-direct-game-batches-cached-vao',files:'sdl-io-idbfs',fonts:'sdl3-ttf',input:'cpp-sdl',launcher:'eagler-touhou/1'}},sdlVersion:'3.4.2',sources,sourceFiles:inventory,sharedSources:['Renderer.cpp','Renderer.hpp','Shaders.hpp','GraphicsState.hpp','AssetPixelFormat.hpp','RenderCommands.hpp','LegacyGraphics.hpp','ExactFloat.hpp','MotionTrack.hpp'],bytes:wasm.length,sha256:sha(wasm),loaderSha256:sha(readFileSync(output)),imports:WebAssembly.Module.imports(module),exports:WebAssembly.Module.exports(module),toolchain};
if(fixtures)report.diagnostic=true;
report.sourceDigest=digest(JSON.stringify(inventory));
writeFileSync(resolve(out,'build.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({game,profile,bytes:wasm.length,sha256:report.sha256,output},null,2));
