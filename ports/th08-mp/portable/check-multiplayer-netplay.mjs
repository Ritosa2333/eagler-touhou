import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {WASI} from 'node:wasi';
const root=resolve(import.meta.dirname,'..');
const sdk=process.env.WASI_SDK_PATH??resolve(root,'../../toolchains/wasi-sdk-34.0-x86_64-windows');
const compiler=resolve(sdk,'bin',process.platform==='win32'?'clang++.exe':'clang++');
if(!existsSync(compiler))throw Error('WASI SDK not found: '+compiler);
const out=resolve(root,'artifacts/multiplayer-tests');mkdirSync(out,{recursive:true});
const common=resolve(process.env.EAGLER_COMMON_ROOT??resolve(root,'../../common')),title=resolve(root,'web/cpp/multiplayer');
const wasm=resolve(out,'netplay-runtime.wasm');
const sources=[...['SessionSetup','NetplayRuntime'].map(name=>resolve(title,name+'.cpp')),
  ...['NetplayProtocol','NetplayCore','FrameDriver','NetplaySession'].map(name=>resolve(common,'core/netplay',name+'.cpp')),
  resolve(root,'../../tests/th08/netplay-runtime-test.cpp')];
execFileSync(compiler,['--target=wasm32-wasip1','-O2','-std=c++17','-fno-exceptions','-fno-rtti',
  '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1','-I'+title,'-I'+resolve(root,'tests'),'-I'+resolve(common,'include'),
  '-Wl,-z,stack-size=1048576',...sources,'-o',wasm],{windowsHide:true,stdio:'inherit'});
const wasi=new WASI({version:'preview1',args:[],env:{},returnOnExit:true});
const {instance}=await WebAssembly.instantiate(readFileSync(wasm),{wasi_snapshot_preview1:wasi.wasiImport});
const code=wasi.start(instance);if(code!==0)throw Error('Netplay contract tests failed: '+code);
console.log('netplay-runtime: PASS');
const contextWasm=resolve(out,'canonical-context.wasm');
execFileSync(compiler,['--target=wasm32-wasip1','-O2','-std=c++17','-fno-exceptions','-fno-rtti',
  '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1','-Wno-invalid-offsetof',
  resolve(root,'tests/canonical-context-test.cpp'),'-o',contextWasm],{windowsHide:true,stdio:'inherit'});
const contextWasi=new WASI({version:'preview1',args:[],env:{},returnOnExit:true});
const contextInstance=await WebAssembly.instantiate(readFileSync(contextWasm),{wasi_snapshot_preview1:contextWasi.wasiImport});
if(contextWasi.start(contextInstance.instance)!==0)throw Error('Canonical context tests failed');
