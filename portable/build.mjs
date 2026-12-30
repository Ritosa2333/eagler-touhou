import {printingRuntimeInputs, printRuntimeInputs, headerInputs, sdlRuntimeHeaders} from '../../../tools/build/runtime-inputs.mjs';
// Frozen-source SDL3/Emscripten build for the TH11 portable runtime.
// Mirrors th10/th20 portable/build.mjs: compile cpp/game + cpp/sdl + the shared
// Renderer, link a raw-exported ESM loader, and write an attested build.json.
const builtAt=new Date().toISOString();
import {spawn} from 'node:child_process';
import {compilerArguments} from '../../../tools/build/compiler-arguments.mjs';
const compilerArgumentsSource=fileURLToPath(new URL('../../../tools/build/compiler-arguments.mjs',import.meta.url));
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {webTouchBuild} from '../../../common/tools/web-touch.mjs';
import {commonRoot,commonInclude,commonThpracHeaders} from './common-root.mjs';
export async function buildApplication(diagnostic) {
const diagnostics=process.env.TH11_DIAGNOSTICS==='1'||process.argv.includes('--diagnostics');
const lab=Boolean(diagnostic);
const workspace=resolve(fileURLToPath(new URL('../',import.meta.url))),root=resolve(workspace,'web'),out=resolve(root,process.env.TH11_OUTPUT||(lab?'artifacts/presentation-lab':diagnostics?'artifacts/presentation-diagnostics':'artifacts/sdl3'));if(!printingRuntimeInputs)mkdirSync(out,{recursive:true});
// TH11 ships no tools/emsdk; prefer an explicit EMSDK, then the shared TH08 SDK.
const sdk=process.env.EMSDK??(existsSync(resolve(workspace,'tools/emsdk'))?resolve(workspace,'tools/emsdk'):resolve(workspace,'../th08/tools/emsdk'));
const emcc=[resolve(sdk,'install/emscripten/emcc.py'),resolve(sdk,'upstream/emscripten/emcc.py')].find(existsSync);
if(!emcc&&!printingRuntimeInputs)throw Error('TH11 build needs an Emscripten SDK (set EMSDK or provide th08/tools/emsdk).');
const env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES??'4'};
const python=process.env.TH_PYTHON??'python';
const run=args=>new Promise((done,reject)=>{const p=spawn(python,[emcc,...compilerArguments(args,{compiler:emcc,output:out})],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';p.stdout.on('data',x=>{log+=x;process.stdout.write(x);});p.stderr.on('data',x=>{log+=x;process.stderr.write(x);});p.on('error',reject);p.on('exit',code=>code?reject(Error('emcc failed '+code+'\n'+log)):done());});
const thprac=process.env.TH_ENABLE_THPRAC==='1'||process.argv.includes('--thprac');
const imgui=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'),'third_party/imgui');
const common=['-O2','-g0','-std=c++17','-ffp-contract=off','-fno-strict-aliasing','-fno-exceptions','-fno-rtti','-DTH_NATIVE_PLATFORM=1','-DTH_ENABLE_THCRAP=1','-DIMGUI_DISABLE_WIN32_FUNCTIONS','-I'+imgui,...(thprac?['-DTH_ENABLE_THPRAC=1']:[]),...(diagnostics?['-DTH11_PRESENTATION_DIAGNOSTICS=1']:[]),...(diagnostic?.flags??[]),'--use-port=sdl3','--use-port=sdl3_ttf'];
const touch=webTouchBuild(commonRoot,out);
common.push('-I'+commonInclude,...touch.flags, '-DEAGLER_WEB_FINAL_OVERLAY=1');
const files=dir=>readdirSync(resolve(root,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):e.name.endsWith('.cpp')?[resolve(root,dir,e.name)]:[]);
const source=[...touch.sources,...files('cpp/game'),...files('cpp/sdl'),resolve(workspace,'portable/sdl/Renderer.cpp')];
source.push(...['imgui.cpp','imgui_draw.cpp','imgui_freetype.cpp','imgui_tables.cpp','imgui_widgets.cpp'].map(n=>resolve(imgui,n)));
const headers=sdlRuntimeHeaders(commonInclude,[...touch.inputs,
  ...headerInputs(resolve(root,'cpp'),imgui,resolve(workspace,'portable/sdl'),resolve(workspace,'portable/input')),
  resolve(commonInclude,'eagler/presentation/SdlWindowSwap.hpp'),
  resolve(commonInclude,'eagler/presentation/FrameCadence.hpp'),resolve(commonInclude,'eagler/presentation/FrameDeadline.hpp'),
  resolve(commonInclude,'eagler/compiler/Intrinsics.hpp'),resolve(commonInclude,'eagler/io/SdlReadFile.hpp'),
  resolve(commonInclude,'eagler/audio/SdlPlayback.hpp'),resolve(commonInclude,'eagler/presentation/Extrapolation.hpp'),
  resolve(commonInclude,'eagler/replay/Workspace.hpp'),resolve(commonInclude,'eagler/wasm/Export.hpp'),
  ...commonThpracHeaders,resolve(commonInclude,'eagler/audio/SdlStreamLock.hpp'),resolve(commonInclude,'eagler/audio/LauncherVolume.hpp'),
  resolve(commonInclude,'eagler/text/Cp932Table.hpp'),resolve(commonInclude,'eagler/text/RuntimeFontRaster.hpp'),
]);
if(diagnostic){
  const entry=resolve(root,'cpp/sdl/Application.cpp'), index=source.indexOf(entry);
  if(index<0)throw Error('Application source missing');
  headers.push(entry,...diagnostic.inputs);
  source[index]=diagnostic.application;
  source.push(...diagnostic.sources);
}
await printRuntimeInputs({workspace,root,sources:source,headers,flags:common});
if(diagnostic)common.push(...diagnostic.prepare(out,readFileSync));
await touch.prepare();
const sha=b=>createHash('sha256').update(b).digest('hex');
const headerHash=sha(headers.map(p=>p+sha(readFileSync(p))).join('\n'));
const objects=resolve(out,'objects');if(!printingRuntimeInputs)mkdirSync(objects,{recursive:true});
const settings=JSON.stringify([common,headerHash]);
async function compile(file){const name=relative(workspace,file).replaceAll('\\','_').replaceAll('/','_').replaceAll(':','_').replaceAll('.','_'),object=resolve(objects,name+'.o'),key=sha(settings+sha(readFileSync(file)));if(existsSync(object)&&existsSync(object+'.key')&&readFileSync(object+'.key','utf8')===key)return object;await run([...common,...touch.compile(file),'-c',file,'-o',object]);writeFileSync(object+'.key',key);return object;}
console.log('Build th11 C++ / SDL3 / Emscripten');
// Prepare SDK ports once, including when all game objects are already cached.
await run([...common,'-x','c++','-fsyntax-only','-']);
const buildJobs=Math.max(1,Math.min(16,Number.parseInt(process.env.TH_BUILD_JOBS||'4',10)||4));
const objectsBuilt=[];let cursor=0,done=0;await Promise.all(Array.from({length:buildJobs},async()=>{while(cursor<source.length){const i=cursor++;objectsBuilt[i]=await compile(source[i]);if(++done%40===0)console.log(done+'/'+source.length+' translation units');}}));
const loader=resolve(out,'th11-sdl.mjs');
const exported=['_malloc','_free','_th11_validate_file','_th11_save_scores','_th11_save_replay','_th11_initialize','_th11_music_enabled','_th11_audio_statistics','_th11_return_title','_th11_restart','_th11_error','_th11_frame','_th11_phase','_th11_pause','_th11_resume','_th11_loop_start','_th11_loop_stop','_th11_loop_pause','_th11_key','_th11_keys_clear','_th11_always_hitbox','_th11_touch','_th11_touch_cancel','_th11_touch_options','_th11_touch_controls','_th11_touch_stick'];
if(thprac)exported.push('_th11_practice_configure');
await run([...common,...touch.link,'--no-entry','-sDEFAULT_TO_CXX=1','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576','-sINITIAL_MEMORY=134217728','-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1','-lidbfs.js','-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2','-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0','-sEXPORTED_FUNCTIONS='+exported.join(','),...objectsBuilt,'-o',loader]);
const wasm=readFileSync(loader.replace('.mjs','.wasm')),module=new WebAssembly.Module(wasm);
const sourceFiles=[...source.map(p=>resolve(workspace,relative(workspace,p))),...headers,fileURLToPath(import.meta.url),compilerArgumentsSource].sort();
const inventory=Object.fromEntries(sourceFiles.map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(readFileSync(p))]));
const sdkMetadata=resolve(sdk,'touhou-sdk.json');
const toolchain=existsSync(sdkMetadata)?JSON.parse(readFileSync(sdkMetadata)):{emsdkRoot:relative(workspace,sdk).replaceAll('\\','/'),layout:'external'};
const report={builtAt,game:'th11',kind:'cpp-sdl3',profile:lab?'presentation-lab':diagnostics?'sdl3-diagnostics':'sdl3',diagnostic:lab||diagnostics,version:'1.0.0-sdl3',features:{thprac,languages:true,focusHitbox:false},architecture:{loop:'cpp-original-cadence-skip-expired-single-tick',audio:'cpp-miniaudio-vorbis-sdl3-stream',renderer:'cpp-gles-semantic-batched',graphicsInterface:'semantic-state-texture-matrix',vertexUpload:'web-bufferData-direct-game-batches-cached-vao',files:'sdl-io-idbfs',fonts:'cpp-shared-gothic-on-demand-argb4444',input:'cpp-sdl',launcher:'eagler-touhou/1'},sdlVersion:'3.4.2',sources:source.map(p=>relative(workspace,p).replaceAll('\\','/')),sourceFiles:inventory,sharedSources:['Renderer.cpp','Renderer.hpp','Shaders.hpp','GraphicsState.hpp','RenderCommands.hpp','MotionTrack.hpp','TouchController.hpp'],bytes:wasm.length,sha256:sha(wasm),loaderSha256:sha(readFileSync(loader)),imports:WebAssembly.Module.imports(module),exports:WebAssembly.Module.exports(module),toolchain};
writeFileSync(resolve(out,'build.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({game:'th11',bytes:wasm.length,sha256:report.sha256,output:loader},null,2));

}

if(import.meta.main){
  if(process.env.TH11_PRESENTATION_LAB==='1'||process.argv.includes('--presentation-lab'))
    throw Error('Select the presentation lab build from the test suite');
  await buildApplication();
}
