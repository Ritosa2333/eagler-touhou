import {isSourceDependency,parseMakeDependencies,sourceDependencyTool} from '../../../tools/build/source-dependencies.mjs';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {WASI} from 'node:wasi';

// Resource-free regression of real title/music/results/ending key consumers.
// The raw_pressed word is two-byte aligned, but not four-byte aligned.
// Usage: WASI_SDK_PATH=/path/to/wasi-sdk node tests/th10/portable/check-menu-input.mjs
// Optional TH10_TEST_UBSAN=1 enables trapping undefined-behavior checks.
const root=resolve(import.meta.dirname,'../../../ports',process.argv.includes('--multiplayer')?'th10-mp':'th10');
const sdk=process.env.WASI_SDK_PATH;
if(!sdk)throw Error('Set WASI_SDK_PATH to an installed WASI SDK directory.');
const compiler=resolve(sdk,'bin',process.platform==='win32'?'clang++.exe':'clang++');
if(!existsSync(compiler))throw Error(`WASI compiler not found: ${compiler}`);
const sanitized=process.env.TH10_TEST_UBSAN==='1';
const out=resolve(process.env.TH10_TEST_ARTIFACTS || resolve(root,'artifacts'),'menu-input'+(sanitized?'-ubsan':''));mkdirSync(out,{recursive:true});
const metadataPath=resolve(out,'build.json');rmSync(metadataPath,{force:true});
const flags=['--target=wasm32-wasip1','-I',root,'-I',resolve(root,'../../common/include'),'-O2','-std=c++17','-Wall','-Wextra','-Werror',
    '-DTH_NATIVE_PLATFORM=1','-fno-exceptions','-fno-rtti','-ffp-contract=off','-fno-strict-aliasing','-ffunction-sections','-fdata-sections'];
if(sanitized)flags.push('-fsanitize=undefined','-fsanitize-trap=undefined');
// The real title binding includes LauncherVolume.hpp and needs SDL declarations.
// Isolate SDL headers so host C library headers cannot leak into WASI.
const sdl=[process.env.SDL3_INCLUDE_DIR, process.env.EM_CACHE&&resolve(process.env.EM_CACHE,'sysroot/include'),
    process.env.EMSDK&&resolve(process.env.EMSDK,'upstream/emscripten/cache/sysroot/include'), '/usr/include']
    .find(path=>path&&existsSync(resolve(path,'SDL3/SDL.h')));
if(!sdl)throw Error('Set SDL3_INCLUDE_DIR to the directory containing SDL3/SDL.h');
const includes=resolve(out,'include');
rmSync(includes,{recursive:true,force:true});
cpSync(resolve(sdl,'SDL3'),resolve(includes,'SDL3'),{recursive:true,dereference:true});
const linkFlags=['--target=wasm32-wasip1','-Wl,-z,stack-size=1048576','-Wl,--gc-sections'];
const dependencies=new Set([sourceDependencyTool,fileURLToPath(import.meta.url)]);
function compile(source,name,compileFlags){
    const object=resolve(out,name+'.o'),depfile=object+'.d';
    execFileSync(compiler,[...compileFlags,'-MMD','-MF',depfile,'-MT','source','-c',resolve(root,source),'-o',object],{cwd:root,stdio:'inherit'});
    for(const token of parseMakeDependencies(readFileSync(depfile,'utf8'))){
        const path=resolve(root,token),name=relative(root,path);
        if(!isSourceDependency(root,name)&&!isSourceDependency(root,name,import.meta.dirname))throw Error(`Project dependency outside checkout: ${path}`);
        dependencies.add(path);
    }
    return object;
}
const softfloatFlags=['--target=wasm32-wasip1','-O2','-x','c','-std=c11','-DSOFTFLOAT_FAST_INT64','-DINLINE_LEVEL=5','-ffunction-sections','-fdata-sections'];
const softfloat=compile('web/cpp/rebuild/third_party/softfloat.c','softfloat',softfloatFlags);
const room=process.argv.includes('--multiplayer');
for(const multiplayer of room?[false,true]:[false]){
    const variant=multiplayer?'multiplayer':'ordinary';
    const variantFlags=[...flags,...(room?['-DTH10_TEST_ROOM_PREVIEW=1']:[]),...(multiplayer?['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1']:[])];
    // Compile the real owner bindings as well as executing the small fixture.
    // Existing platform sources are not warning-clean, so keep errors strict
    // for fixture/game sources without upgrading legacy platform warnings.
    const bindingFlags=[...variantFlags.filter(flag=>flag!=='-Werror'),'-isystem',includes];
    for(const source of ["web/cpp/platform/Title.cpp", "web/cpp/platform/WorldResults.cpp", "web/cpp/platform/Credits.cpp"])
        compile(source,variant+'-binding-'+source.split('/').at(-1).replace('.cpp',''),bindingFlags);
    const objects=[softfloat,compile(resolve(import.meta.dirname,'menu-input-test.cpp'),variant+'-test',variantFlags),
        ...['GameInput','Arithmetic','GameMath','Timer','MenuCursor','TitleMenu','TitleMain','MusicRoom','LocalizationStub','AnmRegistry','Results','ResultsPause','Ending','Dialogue','BackgroundThread'].map(name=>compile(`web/cpp/game/${name}.cpp`,variant+'-'+name,variantFlags))];
    const wasm=resolve(out,variant+'.wasm');
    execFileSync(compiler,[...linkFlags,...objects,'-o',wasm],{cwd:root,stdio:'inherit'});
    const wasi=new WASI({version:'preview1',args:[variant],env:{},returnOnExit:true});
    const {instance}=await WebAssembly.instantiate(readFileSync(wasm),{wasi_snapshot_preview1:wasi.wasiImport});
    const code=wasi.start(instance);if(code!==0)throw Error(`${variant} failed: ${code}`);
    const ending=resolve(out,variant+'-ending-controls.wasm');
    const endingTest=compile(resolve(import.meta.dirname,'ending-controls-check.cpp'),variant+'-ending-controls',variantFlags);
    execFileSync(compiler,[...linkFlags,...objects.filter(object=>!object.endsWith(variant+'-test.o')),endingTest,'-o',ending],{cwd:root,stdio:'inherit'});
    const endingWasi=new WASI({version:'preview1',args:[variant],env:{},returnOnExit:true});
    const {instance:endingInstance}=await WebAssembly.instantiate(readFileSync(ending),{wasi_snapshot_preview1:endingWasi.wasiImport});
    if(endingWasi.start(endingInstance)!==0)throw Error(`${variant} first-view Ending controls failed`);

}
writeFileSync(metadataPath,JSON.stringify({passed:true,runtime:'wasm32-wasip1',node:process.version,
    compiler:execFileSync(compiler,['--version'],{encoding:'utf8'}).trim(),compileFlags:flags,softfloatFlags,linkFlags,sanitized,
    bindingCompileFlags:[...flags.filter(flag=>flag!=='-Werror'),'-isystem',includes],
    variants:room?['ordinary','multiplayer']:['ordinary'],productionExecution:['GameInput::update_raw','TitleMenu::update_prompt','TitleMenu::update_main','MusicRoom::update','Results::update_pause','EndingScript::update','Ending::update (first-view Z/Enter/Ctrl fixture)'],
    dependencyScope:'Clang -MMD non-system source/header closure plus this driver; SDK system headers/libraries excluded',
    sources:Object.fromEntries([...dependencies].sort().map(path=>[relative(root,path).replaceAll('\\','/'),createHash('sha256').update(readFileSync(path)).digest('hex')]))},null,2)+'\n');
