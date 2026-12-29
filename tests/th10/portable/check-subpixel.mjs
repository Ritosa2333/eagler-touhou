import {sourceObjectPath} from '../../../tools/build/source-object.mjs';
import {root, port, fixture, emcc, sdk, includes} from './paths.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {WASI} from 'node:wasi';
import {createHash} from 'node:crypto';
const out=resolve(root,'web/artifacts/subpixel');mkdirSync(out,{recursive:true});
const multiplayer=port.endsWith('-mp');
const profile=multiplayer?'multiplayer':'sdl3';
const obj=resolve(root,'web',process.env.TH10_OUTPUT || 'artifacts/'+profile,'objects');
// Refuse stale build objects. An explicit renderer override is reserved for
// the before/after negative control; the current build must still be fresh.
const build=JSON.parse(readFileSync(resolve(obj,'../build.json'),'utf8'));
if(build.game!=='th10'||build.profile!==profile||build.diagnostic)throw Error('Expected production build for '+port);
for(const [name,expected] of Object.entries(build.sourceFiles)){
    const actual=createHash('sha256').update(readFileSync(resolve(root,name))).digest('hex');
    if(actual!==expected)throw Error('Rebuild before testing modified source: '+name);
}
const file=resolve(out,'renderer-check.wasm');
execFileSync(process.env.TH_PYTHON??'python',[emcc(),...includes,
'-O2','-std=c++17','-DTH_NATIVE_PLATFORM=1',...(multiplayer?['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1']:[]),'-fno-exceptions','-fno-rtti','-sDEFAULT_TO_CXX=1',
fixture('subpixel-check.cpp'),
...(multiplayer?[fixture('../multiplayer/live-motion-disabled-stub.cpp')]:[]),
...['AnmRenderer','Arithmetic','GameMath'].map(n=>n==='AnmRenderer'&&process.env.TH_RENDERER_OBJECT?resolve(process.env.TH_RENDERER_OBJECT):sourceObjectPath(obj,root,resolve(root,'web/cpp/game',n+'.cpp'))),
sourceObjectPath(obj,root,resolve(root,'web/cpp/rebuild/third_party/softfloat.c')),'-sSTANDALONE_WASM=1','-sSTACK_SIZE=1048576','-o',file],
{env:{...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten')},windowsHide:true,stdio:'inherit'});
const wasi=new WASI({version:'preview1',args:[],env:{},returnOnExit:true});
const module=await WebAssembly.compile(readFileSync(file));
const instance=await WebAssembly.instantiate(module,{wasi_snapshot_preview1:wasi.wasiImport});
const code=wasi.start(instance);if(code)throw Error('Renderer regression failed: '+code);
