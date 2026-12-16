import {webRoomHudBuild} from '../../../../common/tools/web-room-hud.mjs';
import {embeddedInputs, printingRuntimeInputs, printRuntimeInputs, headerInputs, addSharedHeaders, webObjectCacheKey} from '../../../../tools/build/runtime-inputs.mjs';
// Named C++ game application using the same shared SDL3/WebGL2 renderer.
import {spawn,execFileSync} from 'node:child_process';import {readFileSync,readdirSync,mkdirSync,existsSync,writeFileSync} from 'node:fs';import {resolve,relative} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),workspace=resolve(root,'..'),sdk=resolve(process.env.TH075_EMSDK||process.env.EMSDK||resolve(workspace,'../../toolchains/emsdk')),out=process.env.EAGLER_RUNTIME_BUILD_DIR?resolve(process.env.EAGLER_RUNTIME_BUILD_DIR):resolve(root,process.argv.includes('--multiplayer')?'artifacts/sdl3-multiplayer':'artifacts/sdl3'),objects=resolve(out,'objects');if(!printingRuntimeInputs)mkdirSync(objects,{recursive:true});
const release=process.argv.includes('--release'),eagler=process.argv.includes('--eagler'),testHarness=process.argv.includes('--test-harness');
const acceptancePath=resolve(root,"reference/release-acceptance.json"),acceptance=existsSync(acceptancePath)?JSON.parse(readFileSync(acceptancePath,"utf8")):null;
if(release&&!acceptance?.completeGame)throw Error("Complete native/browser acceptance before building the production release.");
const multiplayer=process.argv.includes('--multiplayer'),common=resolve(process.env.EAGLER_COMMON_ROOT||resolve(workspace,'../../common'));
const flags=['-I'+resolve(common,'include'),...(multiplayer?['-DTH075_MULTIPLAYER=1','-I'+resolve(root,'cpp')]:[]),'-O2','-g0','-std=c++17','-ffp-contract=off','-fno-strict-aliasing','-fno-exceptions','-fno-rtti','-DTH_NATIVE_PLATFORM=1',`-DTH075_DEVELOPMENT_HARNESS=${release?0:1}`,'--use-port=sdl3','--use-port=sdl3_ttf','-sUSE_ZLIB=1'];
const env={...process.env,EM_CONFIG:resolve(sdk,'.emscripten'),EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES||'4'};
const compiler=['install','upstream'].map(p=>resolve(sdk,p,'emscripten/emcc.py')).find(existsSync);
if(!compiler&&!printingRuntimeInputs)throw Error('Set TH075_EMSDK or EMSDK');
const run=args=>new Promise((done,fail)=>{if(args.join(' ').length>20000){const rsp=resolve(out,'link-arguments.rsp');writeFileSync(rsp,args.map(arg=>JSON.stringify(arg)).join('\n'));args=['@'+rsp];}const p=spawn(process.env.TH_PYTHON||process.env.PYTHON||'python',[compiler,...args],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';for(const s of [p.stdout,p.stderr])s.on('data',b=>{log+=b;process.stdout.write(b);});p.on('error',fail);p.on('exit',code=>code?fail(Error('TH075 SDL probe build failed '+code+'\n'+log)):done());});
const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(resolve(dir,e.name)):/\.(cpp|hpp|h|inc)$/.test(e.name)?[resolve(dir,e.name)]:[]);
const sources=[...files(resolve(root,'cpp')).filter(p=>p.endsWith('.cpp')),resolve(workspace,'portable/sdl/Renderer.cpp')],headers=[...files(resolve(root,'cpp')).filter(p=>!p.endsWith('.cpp')),...files(resolve(workspace,'portable/sdl')).filter(p=>!p.endsWith('.cpp')),resolve(workspace,'portable/input/KeyboardMap.inc')].sort();
if(multiplayer)sources.push(resolve(common,'platform/web/netplay/BrowserPeerTransport.cpp'),...['NetplayProtocol.cpp','NetplayCore.cpp','NetplaySession.cpp','SessionChannel.cpp'].map(n=>resolve(common,'core/netplay',n)));
const sha=b=>createHash('sha256').update(b).digest('hex');
// Eagler text rasterization is a platform adapter, like cpp/sdl. Its
// current bytes are attested in build.json; the historical reference stays frozen.
const platformText=new Set(['th075_web/cpp/game/TextRaster.cpp','th075_web/cpp/game/TextRaster.hpp']);
if(release)for(const [p,h]of Object.entries({...acceptance.sourceHashes,...acceptance.headerHashes}))if((!eagler||(!p.startsWith('th075_web/cpp/sdl/')&&!platformText.has(p)))&&sha(readFileSync(resolve(workspace,p.replace(/^th075_web\//,'web/'))))!==h)throw Error("Source changed after acceptance: "+p);
headers.push(resolve(common,'browser/browser-gamepad-input.hpp'),resolve(common,'include/eagler/text/RuntimeFontRaster.hpp'));
if(multiplayer)headers.push(...headerInputs(resolve(common,'include')),resolve(common,'browser/adonis-calibration.mjs'));
else headers.push(...['include/eagler/audio/WebSfx.hpp','include/eagler/input/BrowserGamepad.hpp'].map(path=>resolve(common,path)));
headers.push(resolve(workspace,'../th075/web/cpp/sdl/ReplayPlayback.hpp'));
const hud=multiplayer ? webRoomHudBuild(common,out) : null;
if(hud){
 flags.push(...hud.flags,'-DIMGUI_DISABLE_WIN32_FUNCTIONS','-I'+hud.imgui);
 headers.push(...hud.inputs,...headerInputs(hud.imgui,hud.overlay));
 sources.push(...hud.sources,...hud.imguiSources);
}
const embedded=embeddedInputs(sources,workspace);
addSharedHeaders(headers, common);
await printRuntimeInputs({workspace,root:workspace,sources,headers,flags});
hud?.generate();
await run([...flags,'-x','c++','-fsyntax-only','-']);
const headerHash=sha(headers.map(p=>p+sha(readFileSync(p))).join('\n')),settings=JSON.stringify([flags,headerHash]);
const built=[];let cursor=0;await Promise.all(Array.from({length:Math.max(1,Math.min(16,Number(process.env.TH_BUILD_JOBS)||4))},async()=>{while(cursor<sources.length){const i=cursor++,file=sources[i],harnessRuntime=testHarness&&file.endsWith('BrowserRuntime.cpp'),object=resolve(objects,relative(workspace,file).replaceAll('\\','_').replaceAll('/','_')+(harnessRuntime?'.harness':'')+'.o'),key=sha(settings+embedded.key(file)+sha(readFileSync(file))+(harnessRuntime?'test-harness':''));if(!existsSync(object)||!existsSync(object+'.key')||readFileSync(object+'.key','utf8')!==webObjectCacheKey(object, key, root)){await run([...flags,...(harnessRuntime?['-UTH075_DEVELOPMENT_HARNESS','-DTH075_DEVELOPMENT_HARNESS=1']:[]),'-MMD','-MF',object + '.d','-MT','source','-c',file,'-o',object]);writeFileSync(object+'.key',webObjectCacheKey(object, key, root, true));}built[i]=object;}}));
const loader=resolve(out,release&&!testHarness?'th075.mjs':'th075-harness.mjs');await run([...flags,'--no-entry','-sDEFAULT_TO_CXX=1','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1','-sINITIAL_MEMORY=67108864','-sMAXIMUM_MEMORY=536870912','-sSTACK_SIZE=1048576','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0','-sFILESYSTEM=1','-lidbfs.js','-sASYNCIFY=1','-sASYNCIFY_STACK_SIZE=2097152','-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2','-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0','-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,HEAP32,HEAPU32,UTF8ToString,ccall,stringToUTF8,lengthBytesUTF8','-sEXPORTED_FUNCTIONS='+['_malloc','_free','_th075_initialize','_th075_error','_th075_frame','_th075_phase','_th075_scene','_th075_tick','_th075_key','_th075_keys_clear','_th075_loop_pause','_th075_touch_controls','_th075_touch_stick','_th075_validate_file','_th075_save_scores','_th075_save_replay','_th075_return_title','_th075_pause','_th075_resume','_th075_restart',...(release&&!testHarness?[]:['_th075_probe_scene','_th075_probe_battle'])].join(','),...built,'--emit-symbol-map','-o',loader]);
const wasm=readFileSync(loader.replace('.mjs','.wasm'));writeFileSync(resolve(out,testHarness?'test-harness-build.json':'build.json'),JSON.stringify({builtAt:new Date().toISOString(),eagler,multiplayer,kind:release&&!testHarness?'th075-sdl3-web-release':'th075-sdl3-game-harness',completeGame:release&&!testHarness&&acceptance.completeGame,published:false,acceptance:release?"reference/release-acceptance.json":null,bytes:wasm.length,sha256:sha(wasm),architecture:{renderer:'cpp-gles-semantic-batched',graphicsInterface:'semantic-state-texture-matrix',vertexUpload:'web-bufferData-direct-game-batches-cached-vao',legacyDevice:false},sources:Object.fromEntries(sources.map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(readFileSync(p))])),headers:Object.fromEntries([...headers,...embedded.files].map(p=>[relative(workspace,p).replaceAll('\\','/'),sha(readFileSync(p))]))},null,2)+'\n');console.log(JSON.stringify({loader,bytes:wasm.length}));

