import {embeddedInputs, printingRuntimeInputs, printRuntimeInputs, headerInputs} from '../../../../tools/build/runtime-inputs.mjs';
// TH09 SDL host built from the authored C++ implementation.
import {spawn} from 'node:child_process';
import {compilerArguments} from '../../../../tools/build/compiler-arguments.mjs';
const compilerArgumentsSource=fileURLToPath(new URL('../../../../tools/build/compiler-arguments.mjs',import.meta.url));
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
// A separate application entry can build a diagnostic host. The CLI always
// packages the production entry and includes no external diagnostics.
export async function buildSdl({application, includes=[], dependencies=[]}={}) {
const buildArgs=process.argv.slice(2);
const standalone=buildArgs.includes('--standalone');
if(standalone&&(application||buildArgs.includes('--multiplayer')))throw Error('The standalone game cannot use the multiplayer or diagnostic entry');
const emsdkArgIndex=buildArgs.findIndex(arg=>arg==='--emsdk');
const emsdkArgEquals=buildArgs.find(arg=>arg.startsWith('--emsdk='));
let requestedEmsdk=emsdkArgEquals?.slice('--emsdk='.length);
if(emsdkArgIndex>=0){
  if(!buildArgs[emsdkArgIndex+1]||buildArgs[emsdkArgIndex+1].startsWith('--'))throw Error('Missing value for --emsdk');
  requestedEmsdk=buildArgs[emsdkArgIndex+1];
}
if(requestedEmsdk==='')throw Error('Missing value for --emsdk');
const release=!application;
const builtAt=new Date().toISOString();
const profiling=process.env.TH09_PROFILE==='1';
const audioSimd=process.env.TH09_AUDIO_SIMD==='1';
if(release&&profiling)throw Error('Profiling symbols are diagnostic-only');
const root=fileURLToPath(new URL('../',import.meta.url)),workspace=resolve(root,'..'),commonRoot=resolve(process.env.EAGLER_COMMON_ROOT??resolve(workspace,'../../common'));
if(!existsSync(resolve(commonRoot,standalone?'include/eagler/input/LauncherKeyboard.hpp':'include/eagler/netplay/SessionChannel.hpp')))throw Error('Initialize the pinned eagler-common submodule before building TH09');
const sdkCandidates=[requestedEmsdk,process.env.TH09_EMSDK,process.env.EMSDK,resolve(workspace,'tools/emsdk')].filter(Boolean);
const sdk=sdkCandidates.find(path=>existsSync(resolve(path,'.emscripten'))&&['install','upstream'].some(layout=>existsSync(resolve(path,layout,'emscripten/emcc.py'))&&existsSync(resolve(path,layout,'emscripten/tools')))) ?? (printingRuntimeInputs ? resolve(workspace,'tools/emsdk') : null);
if(!sdk)throw Error('Emscripten SDK not found. Pass --emsdk PATH or set TH09_EMSDK/EMSDK to the Emscripten 6.0.9 root (it must contain .emscripten and install/ or upstream/ emscripten files).');
const emcc=['install','upstream'].map(layout=>resolve(sdk,layout,'emscripten/emcc.py')).find(existsSync);
const out=resolve(root,process.env.TH09_OUTPUT||(standalone?'artifacts/sdl-standalone':release?'artifacts/sdl-release':'artifacts/sdl3')),objects=resolve(out,'objects');if(!printingRuntimeInputs)mkdirSync(objects,{recursive:true});
const env={...process.env,EM_CONFIG:resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES??'4'};
const common=['-O2','-g0','-std=c++17','-ffp-contract=off','-fno-strict-aliasing','-fno-exceptions','-fno-rtti','-I'+resolve(commonRoot,'include'),'-I'+resolve(root,'cpp/sdl'),
  standalone?'-DTH09_WEB_STANDALONE=1':'-I'+resolve(root,'cpp/multiplayer'),
  '-DTH_NATIVE_PLATFORM=1','-DTH_ENABLE_THCRAP=1','-DTH09_DIAGNOSTICS='+Number(!release),'--use-port=sdl3','--use-port=sdl3_ttf'];
for(const directory of includes)common.push('-I'+directory);
const run=args=>new Promise((accept,reject)=>{const child=spawn(process.env.TH_PYTHON??process.env.PYTHON??'python',[emcc,...compilerArguments(args,{compiler:emcc,output:out})],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log+=b;process.stdout.write(b);});child.on('error',reject);child.on('exit',code=>code?reject(Error('TH09 Emscripten build failed '+code+'\n'+log)):accept());});
const source=[];
const directories=['cpp/game','cpp/sdl'];
if(!standalone)directories.push('cpp/multiplayer');
for(const dir of directories)for(const name of readdirSync(resolve(root,dir)).filter(n=>n.endsWith('.cpp')).sort()){
  if(standalone&&dir==='cpp/sdl'&&name==='SharedPeerTransport.cpp')continue;
  source.push(resolve(root,dir,name));
}
if(!standalone){
  source.push(resolve(commonRoot,'platform/web/netplay/BrowserPeerTransport.cpp'));
  for(const name of ['NetplayCore','NetplayProtocol','NetplaySession','SessionChannel','RollbackJournal'])source.push(resolve(commonRoot,'core/netplay',name+'.cpp'));
}
source.push(resolve(workspace,'portable/sdl/Renderer.cpp'));
if(application)source[source.indexOf(resolve(root,'cpp/sdl/Application.cpp'))]=application;
const hud=release&&!standalone?(await import('../../../../common/tools/web-room-hud.mjs')).webRoomHudBuild(commonRoot,out):null;
if(hud){
 common.push(...hud.flags,'-DIMGUI_DISABLE_WIN32_FUNCTIONS','-I'+hud.imgui);
 source.push(...hud.sources,...hud.imguiSources);
}
// Keep the ordinary target's cache and input report independent of room code.
const gameHeaders=standalone
  ?headerInputs(...[...directories,'cpp/third_party'].map(dir=>resolve(root,dir)),
    ...['audio','input','io','presentation'].map(dir=>resolve(commonRoot,'include/eagler',dir)))
    .filter(file=>file!==resolve(root,'cpp/game/NetworkInput.hpp')&&
      file!==resolve(commonRoot,'include/eagler/input/SdlCallbackRoomInput.hpp')&&
      !relative(root,file).replaceAll('\\','/').startsWith('cpp/sdl/netplay/'))
  :headerInputs(resolve(root,'cpp'),resolve(commonRoot,'include'));
const headers=[
  ...dependencies,
  ...(hud?[...hud.inputs,...headerInputs(hud.imgui,hud.overlay)]:[]),
  ...gameHeaders,...headerInputs(resolve(workspace,'portable/sdl'),resolve(workspace,'portable/input')),
  resolve(root,'cpp/third_party/miniz/miniz.c'),
].sort();
await printRuntimeInputs({workspace,root,sources:source,headers,flags:common});
hud?.generate();
const embedded=embeddedInputs(source,root);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),headerHash=createHash('sha256');for(const name of headers)headerHash.update(name).update(readFileSync(name));const settings=JSON.stringify([common,headerHash.digest('hex')]);
// Keep SIMD opt-in and confined to the audio translation unit. The linker
// detects its target features; game logic and SDL ports keep their old flags.
const audioSource=resolve(root,'cpp/sdl/AudioDevice.cpp');
const sourceFlags=file=>audioSimd&&file===audioSource?['-msimd128']:[];
async function compile(file){const flags=sourceFlags(file),name=relative(workspace,file).replaceAll('\\','_').replaceAll('/','_'),object=resolve(objects,name+'.o'),key=sha(settings+embedded.key(file)+(flags.length?JSON.stringify(flags):'')+sha(readFileSync(file)));if(existsSync(object)&&existsSync(object+'.key')&&readFileSync(object+'.key','utf8')===key)return object;await run([...common,...flags,'-c',file,'-o',object]);writeFileSync(object+'.key',key);return object;}
// The shared unit warms SDL's cached ports before independent compilations.
const sharedPath=source.pop(),shared=await compile(sharedPath),outputs=new Array(source.length);let cursor=0,done=0;
const requestedJobs=Number(process.env.TH09_BUILD_JOBS||process.env.TH_BUILD_JOBS||4);
if(!Number.isInteger(requestedJobs)||requestedJobs<1)throw Error('TH_BUILD_JOBS must be a positive integer');
const buildJobs=Math.min(4,requestedJobs);
if(!Number.isInteger(buildJobs)||buildJobs<1||buildJobs>4)throw Error('TH09_BUILD_JOBS must be 1..4');
await Promise.all(Array.from({length:buildJobs},async()=>{while(cursor<source.length){const index=cursor++;outputs[index]=await compile(source[index]);if(++done%25===0)console.log(done+'/'+source.length+' source files');}}));
const loader=resolve(out,release?'th09.mjs':'th09-presentation.mjs');
await run([...common,...(profiling?['--profiling-funcs']:[]),'--no-entry','-sDEFAULT_TO_CXX=1','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576','-sINITIAL_MEMORY=134217728','-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1','-lidbfs.js','-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,HEAP32,HEAPU32','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2','-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0',...outputs,shared,'-o',loader]);
const wasm=readFileSync(loader.replace('.mjs','.wasm')),module=new WebAssembly.Module(wasm);
const exports=new Set(WebAssembly.Module.exports(module).map(e=>e.name));
if(!exports.has('th09_game_open'))throw Error('Missing game entry point');
if(standalone){
  if([...exports].some(name=>/^th09_(?:room|peer|rollback|spectator)_/.test(name)))throw Error('Room entry point in standalone TH09');
}else if(!exports.has('th09_room_return'))throw Error('Room menu return entry point is missing');
if(release&&[...exports].some(name=>name.startsWith('th09_probe_')||name==='th09_title_open'))throw Error('Development entry point in release');
const kind=standalone?'th09-native-web-standalone':release?'th09-native-web-release-candidate':'th09-presentation-harness';
writeFileSync(resolve(out,'build.json'),JSON.stringify({kind,builtAt,completeGame:false,audioSimd,compilerFlags:common,sourceCompilerFlags:Object.fromEntries(source.filter(file=>sourceFlags(file).length).map(file=>[relative(workspace,file).replaceAll('\\','/'),sourceFlags(file)])),sha256:sha(wasm),loaderSha256:sha(readFileSync(loader)),bytes:wasm.length,imports:WebAssembly.Module.imports(module),exports:WebAssembly.Module.exports(module),sources:Object.fromEntries([...source,sharedPath,...headers,...embedded.files,compilerArgumentsSource,fileURLToPath(import.meta.url)].map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(readFileSync(p))]))},null,2)+'\n');
console.log(JSON.stringify({loader,bytes:wasm.length,sha256:sha(wasm)}));
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await buildSdl();
