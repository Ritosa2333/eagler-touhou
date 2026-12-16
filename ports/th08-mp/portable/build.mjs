import {practiceSources} from '../../../tools/build/thprac.mjs';
import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';
import {sourceObjectPath} from '../../../tools/build/source-object.mjs';
import {embeddedInputs, printingRuntimeInputs, printRuntimeInputs, headerInputs} from '../../../tools/build/runtime-inputs.mjs';
const builtAt=new Date().toISOString();
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const workspace=resolve(fileURLToPath(new URL('../',import.meta.url))),game='th08',root=resolve(workspace,'web');
const presentationLab=process.argv.includes('--presentation-lab'),multiplayerFixtures=process.argv.includes('--multiplayer-fixtures');
const multiplayer=process.argv.includes('--multiplayer')||multiplayerFixtures,printPlan=(process.argv.includes('--print-plan')||printingRuntimeInputs);
const resourceTrace=process.argv.includes('--resource-trace');
if(resourceTrace&&!multiplayer)throw Error('--resource-trace requires a multiplayer build');
if(presentationLab&&multiplayer)throw Error('Presentation Lab and multiplayer are separate build variants.');
if(multiplayerFixtures&&game!=='th08')throw Error('TH08 owns these multiplayer fixtures.');
const profile=multiplayerFixtures?'multiplayer-fixtures':multiplayer?'multiplayer':presentationLab?'presentation-lab':'sdl3',
 out=process.env.TH08_OUTPUT?resolve(root,process.env.TH08_OUTPUT):resolve(process.env.TH08_MP_BUILD_ROOT||resolve(root,'artifacts',profile));
if(!printPlan)if(!printingRuntimeInputs)mkdirSync(out,{recursive:true});
const netplayRoot=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'));
const sdk=process.env.EMSDK??(existsSync(resolve(workspace,'tools/emsdk'))?resolve(workspace,'tools/emsdk'):resolve(workspace,'../toolchains/emsdk'));
const emcc=[resolve(sdk,'install/emscripten/emcc.py'),resolve(sdk,'upstream/emscripten/emcc.py')].find(existsSync);
if(!emcc&&!printPlan)throw Error('Set EMSDK to an installed Emscripten SDK; see docs/adaptation/build.md.');
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES??'4'};
const python=process.env.TH_PYTHON??'python';
const run=(args)=>new Promise((done,reject)=>{
 if(process.platform==='win32'&&args.join(' ').length>24000){
  const response=resolve(out,'compiler-args.rsp.utf-8');
  // Emscripten expands UTF-8 response files before parsing its normal flags.
  writeFileSync(response,args.map(arg=>'"'+arg.replaceAll('\\','\\\\').replaceAll('"','\\"')+'"').join('\n')+'\n');
  args=['@'+response];
 }
 const p=spawn(python,[emcc,...args],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';p.stdout.on('data',x=>{log+=x;process.stdout.write(x);});p.stderr.on('data',x=>{log+=x;process.stderr.write(x);});p.on('error',reject);p.on('exit',code=>code?reject(Error('emcc failed '+code+'\n'+log)):done());
});
const imgui=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'),'third_party/imgui');
const wasmExportHeader=resolve(imgui,'../../include/eagler/wasm/Export.hpp');
const compilerHeader=resolve(imgui,'../../include/eagler/compiler/Intrinsics.hpp');
const common=['-O2','-g0','-fno-strict-aliasing','-ffp-contract=off','-DTH_SDL3=1','-DTH_NATIVE_PLATFORM=1','-DIMGUI_DISABLE_WIN32_FUNCTIONS','--use-port=sdl3','--use-port=sdl3_ttf','-I'+resolve(workspace,'portable/sdl'),'-I'+imgui];
if(resourceTrace)common.push('-DTH_MULTIPLAYER_RESOURCE_TRACE=1');
if(presentationLab){if(game!=='th08')throw Error('Presentation lab currently supports TH08 only');common.push('-DTH_PRESENTATION_AUDIT=1');}
// thcrap-style offline language pack for th08. ON by default, matching the
// always-on thprac convention; TH_ENABLE_THCRAP=0 builds the strict Japanese
// regression baseline (LocalizationStub, no /thcrap/th08/ override reads).
const thcrap=game==='th08'&&(process.env.TH_ENABLE_THCRAP??'1')!=='0';
const excluded=new Set(game==='th10'?['LegacyBridge.cpp','LegacyCallbacks.cpp','Exports.cpp','Freestanding.cpp']:['RuntimeExports.cpp',thcrap?'LocalizationStub.cpp':'Localization.cpp']);
const sources=readdirSync(resolve(root,'cpp/game')).filter(n=>n.endsWith('.cpp')&&!excluded.has(n)).map(n=>'cpp/game/'+n);
sources.push(...readdirSync(resolve(root,'cpp/platform')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/platform/'+n));
sources.push(...readdirSync(resolve(root,'cpp/sdl')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/sdl/'+n));
const hud=webRoomHudBuild(netplayRoot,out);
const hudInputs=multiplayer?[...hud.inputs,...headerInputs(hud.overlay)]:[];
if(multiplayer){
 sources.push(...hud.sources);
 common.push(...hud.flags,'-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1','-DTH_ENABLE_NETPLAY=1','-I'+resolve(root,'cpp/multiplayer'),'-I'+resolve(netplayRoot,'include'));
 sources.push(...readdirSync(resolve(root,'cpp/multiplayer')).filter(n=>n.endsWith('.cpp')).map(n=>'cpp/multiplayer/'+n));
 sources.push(relative(root,resolve(netplayRoot,'platform/web/netplay/BrowserPeerTransport.cpp')).replaceAll('\\','/'),...['NetplayProtocol','NetplayCore','NetplaySession','SessionChannel','RollbackJournal','InputReplay'].map(n=>relative(root,resolve(netplayRoot,'core/netplay',n+'.cpp')).replaceAll('\\','/')));
 if(multiplayerFixtures){common.push('-DTH_MULTIPLAYER_FIXTURES=1');sources.push('../portable/multiplayer/FixtureExports.cpp');}
}
const practice=practiceSources({workspace,game,common:netplayRoot});
sources.push(...practice.sources);
const shared=resolve(workspace,'portable/sdl'),numeric=resolve(workspace,'portable/numeric'),input=resolve(workspace,'portable/input'),renderer=resolve(shared,'Renderer.cpp');
function headers(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?(e.name==='multiplayer'&&!multiplayer?[]:headers(resolve(dir,e.name))):/\.(h|hpp|inc)$/.test(e.name)?[resolve(dir,e.name)]:[]);}
const capturedInputs=new Map();
function observed(path){const bytes=readFileSync(path),digest=createHash('sha256').update(bytes).digest('hex');if(capturedInputs.has(path)&&capturedInputs.get(path)!==digest)throw Error('Source changed during build; rebuild: '+path);capturedInputs.set(path,digest);return bytes;}
common.push('-I'+resolve(netplayRoot,'include'));
const flags=[...common,...(thcrap?['-DTH_ENABLE_THCRAP=1']:[]),'-std=c++20',...practice.flags],linkFlags=multiplayer?['-lwebsocket']:[];
await printRuntimeInputs({workspace,root,sources:[...sources,renderer,resolve(root,game==='th10'?'cpp/rebuild/third_party/softfloat.c':'cpp/third_party/softfloat.c')],headers:[...practice.headers,...hudInputs,wasmExportHeader,compilerHeader,resolve(imgui,'../../include/eagler/audio/WebSfx.hpp'),...headerInputs(imgui,resolve(root,'cpp'),resolve(workspace,'portable/sdl'),resolve(workspace,'portable/numeric'),resolve(workspace,'portable/input'))],flags});
if(printPlan){console.log(JSON.stringify({game,profile,variant:multiplayerFixtures?'multiplayer-fixtures':multiplayer?'multiplayer':'normal',outputDirectory:out,flags,linkFlags,sources},null,2));process.exit(0);}
if(multiplayer)hud.generate();
const netplayHeaders=multiplayer?headers(resolve(netplayRoot,'include')):[];
const fixtureHeaders=multiplayerFixtures?headers(resolve(workspace,'portable/multiplayer')):[];
const dialogueHeaders=[resolve(netplayRoot,'include/eagler/input/DialogueGesture.hpp'),resolve(netplayRoot,'include/eagler/audio/WebSfx.hpp')];
const hash=createHash('sha256');for(const path of [wasmExportHeader,compilerHeader,...headers(resolve(root,'cpp')),...headers(imgui),...headers(shared),...headers(numeric),...headers(input),...netplayHeaders,...hudInputs,...practice.headers,...headers(resolve(netplayRoot,'include/eagler/thprac')),...dialogueHeaders,...fixtureHeaders].sort())hash.update(path).update(observed(path));
const embedded=embeddedInputs(sources,root,observed);
const prefix=JSON.stringify([flags,hash.digest('hex')]);
const objects=resolve(out,'objects');if(!printingRuntimeInputs)mkdirSync(objects,{recursive:true});
const bound=await practice.bind({out,emcc,env,python,flags,run,originals:[...sources.map(p=>resolve(root,p)),renderer]});
async function compile(original,c=false){
 const source=bound.get(original)??original;
 const extra=source===practice.plugin?['-fno-access-control']:source!==original?['-I'+dirname(original)]:[];
 const object=sourceObjectPath(objects,workspace,original);
 const digest=createHash('sha256').update(prefix).update(JSON.stringify(extra)).update(observed(original));
 digest.update(embedded.key(original));
 if(source!==original)digest.update(observed(source)).update(observed(resolve(out,'bound/source_hooks.hpp')));
 const key=digest.digest('hex');
 if(existsSync(object)&&existsSync(object+'.key')&&readFileSync(object+'.key','utf8')===key)return object;
 await run([...(c?[...common,'-std=c11','-DSOFTFLOAT_FAST_INT64','-DINLINE_LEVEL=5']:flags),...extra,'-c',source,'-o',object]);writeFileSync(object+'.key',key);return object;
}
console.log('Build '+game+' C++ / SDL3 / Emscripten'+(game==='th08'?' / TH_ENABLE_THCRAP='+(thcrap?'ON':'OFF'):''));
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
const sourceFiles=[...sources.map(p=>resolve(root,p)),...embedded.files,wasmExportHeader,compilerHeader,...headers(resolve(root,'cpp')),...headers(imgui),...headers(shared),...headers(numeric),...headers(input),...netplayHeaders,...hudInputs,...practice.headers,...headers(resolve(netplayRoot,'include/eagler/thprac')),...dialogueHeaders,...fixtureHeaders,renderer,soft,resolve(workspace,'portable',game+'-services.json'),fileURLToPath(import.meta.url),fileURLToPath(new URL('../../../tools/build/source-object.mjs',import.meta.url))].sort();
const inventory=Object.fromEntries(sourceFiles.map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(readFileSync(p))]));
for(const [path,expected] of capturedInputs)if(sha(readFileSync(path))!==expected)throw Error('Source changed during compilation; do not publish this mixed build. Rebuild: '+path);
const sdkMetadata=resolve(sdk,'touhou-sdk.json');
const toolchain=existsSync(sdkMetadata)?JSON.parse(readFileSync(sdkMetadata)):{emsdkRoot:relative(workspace,sdk).replaceAll('\\','/'),layout:'external'};
const report={builtAt,game,kind:'cpp-sdl3',profile,variant:multiplayerFixtures?'multiplayer-fixtures':multiplayer?'multiplayer':'normal',diagnostic:presentationLab||multiplayerFixtures,version:game==='th10'?'3.5.1-sdl3':'3.4.1-sdl3',features:{thprac:game==='th08',languages:thcrap,focusHitbox:false},...{architecture:{loop:multiplayer&&game==='th08'?'cpp-netplay-bounded-catchup-paced':'cpp-original-cadence-skip-expired-single-tick',audio:'miniaudio-sdl3',renderer:'cpp-gles-semantic-batched',graphicsInterface:'semantic-state-texture-matrix',vertexUpload:'web-bufferData-direct-game-batches-cached-vao',files:'sdl-io-idbfs',fonts:'sdl3-ttf',input:'cpp-sdl',launcher:'eagler-touhou/1'}},sdlVersion:'3.4.2',sources,sourceFiles:inventory,sharedSources:['Renderer.cpp','Renderer.hpp','Shaders.hpp','GraphicsState.hpp','AssetPixelFormat.hpp','RenderCommands.hpp','LegacyGraphics.hpp','ExactFloat.hpp','MotionTrack.hpp'],bytes:wasm.length,sha256:sha(wasm),loaderSha256:sha(readFileSync(output)),imports:WebAssembly.Module.imports(module),exports:WebAssembly.Module.exports(module),toolchain};
writeFileSync(resolve(out,'build.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({game,bytes:wasm.length,sha256:report.sha256,output},null,2));
