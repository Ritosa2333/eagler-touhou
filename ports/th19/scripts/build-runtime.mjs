import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const slash=name=>name.replaceAll('\\','/');
const walk=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(resolve(directory,entry.name)):[resolve(directory,entry.name)]);
const common=resolve(process.env.EAGLER_COMMON_ROOT||resolve(root,'../../common'));
const commonAvailable=existsSync(resolve(common,'include/eagler/input/BrowserGamepad.hpp'));
export const sources=['web/cpp/game','web/cpp/sdl'].flatMap(directory=>readdirSync(resolve(root,directory)).filter(n=>n.endsWith('.cpp')).sort().map(n=>resolve(root,directory,n)));
sources.push(resolve(root,'portable/sdl/Renderer.cpp'));
const headers=['web/cpp','portable/sdl','portable/input'].flatMap(directory=>walk(resolve(root,directory))).filter(name=>/\.(?:h|hpp|inc)$/.test(name));
if(commonAvailable)headers.push(resolve(common,'include/eagler/input/BrowserGamepad.hpp'),resolve(common,'browser/browser-gamepad-input.hpp'),resolve(common,'include/eagler/input/DialogueGesture.hpp'),resolve(common,'include/eagler/audio/WebSfx.hpp'),resolve(common,'include/eagler/presentation/FrameDeadline.hpp'),resolve(common,'include/eagler/presentation/SdlWindowSwap.hpp'));
else headers.push(...walk(resolve(root,'portable/compat')).filter(name=>/\.(?:h|hpp|inc)$/.test(name)));
const compilerFlags=debug=>['-O2',debug?'-g2':'-g0','-std=c++17','-fno-exceptions','-fno-rtti','-ffp-contract=off',
 '-I'+resolve(root,'portable/input'),'-I'+resolve(root,'web/cpp/game'),'-I'+resolve(root,'web/cpp/sdl'),'-I'+resolve(root,'portable/sdl'),
 '-I'+(commonAvailable?resolve(common,'include'):resolve(root,'portable/compat')),
 '--use-port=sdl3','--no-entry','-sDEFAULT_TO_CXX=1',
 '-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web,worker','-sALLOW_MEMORY_GROWTH=1',
 '-sSTACK_SIZE=1048576','-sINITIAL_MEMORY=134217728','-sMAXIMUM_MEMORY=1073741824','-sFILESYSTEM=1',
 '-lidbfs.js','-sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,HEAP32','-sINVOKE_RUN=0','-sEXIT_RUNTIME=0',
 '-sMIN_WEBGL_VERSION=2','-sMAX_WEBGL_VERSION=2'];
// The Launcher compiles one game and then packages each variant from that
// object directory. Only the multiplayer page needs the second WASM module.
const frameName='th19-frames.wasm',receiptName='th19-frames-build.json';
const mp=resolve(root,'multiplayer');
const frameSources=[resolve(mp,'BattleInputs.cpp'),resolve(mp,'WebBattleInputs.cpp'),resolve(common,'core/netplay/NetplayCore.cpp')];
const frameHeaders=[resolve(mp,'BattleInputs.hpp'),resolve(mp,'Versus.hpp'),resolve(common,'include/eagler/input/FrameInput.hpp'),
 ...['FrameDriver','JournalTimeline','NetplayCore','NetplayProtocol'].map(name=>resolve(common,'include/eagler/netplay/'+name+'.hpp'))];
const frameFlags=['-std=c++17','-O2','-fno-exceptions','-fno-rtti','--no-entry','-sSTANDALONE_WASM=1',
 '-sFILESYSTEM=0','-sSTACK_SIZE=65536','-sINITIAL_MEMORY=1048576','-sDEFAULT_TO_CXX=1'];
const frameFiles=[...frameSources,...frameHeaders];
const frameInputId=()=>sha256(JSON.stringify([frameFlags,...frameFiles.map(file=>[slash(relative(root,file)),sha256(readFileSync(file))])]));
const frameReceipt=(directory,inputs)=>({
 schema:'th19-frames/1',inputs,
 artifacts:Object.fromEntries(['th19.mjs','th19.wasm',frameName].map(name=>[name,sha256(readFileSync(resolve(directory,name)))])),
});
function verifyFrames(directory){
 const receipt=resolve(directory,receiptName);
 if(!existsSync(receipt))throw Error('Missing TH19 frame build receipt. Rebuild before multiplayer packaging.');
 const expected=frameReceipt(directory,frameInputId());
 if(JSON.stringify(JSON.parse(readFileSync(receipt,'utf8')))!==JSON.stringify(expected))
  throw Error('TH19 frame module, game build or source inventory differs');
 return expected.artifacts[frameName];
}
export async function main(){
 const args=process.argv.slice(2),allowed=new Set(['--print-inputs','--multiplayer','--release','--package-only','--debug']);
 for(const arg of args)if(!allowed.has(arg))throw Error(`Unknown build argument: ${arg}`);
 const multiplayer=args.includes('--multiplayer'),debug=args.includes('--debug');
 if(args.includes('--print-inputs')){
  const names=[...new Set([...sources,...headers,...(multiplayer?frameFiles:[])])].sort();
  const inputs=Object.fromEntries(names.map(name=>{const bytes=readFileSync(name);return [slash(relative(root,name)),{bytes:bytes.length,sha256:sha256(bytes)}];}));
  console.log(JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:'th19',variant:multiplayer?'multiplayer':'normal',translationUnits:(multiplayer?[...sources,...frameSources]:sources).map(name=>slash(relative(root,name))),inputs,compilerFlags:compilerFlags(debug),...(multiplayer?{frameFlags}:{})},null,2));
  return;
 }
 const output=resolve(process.env.TH19_OUTPUT_DIR||resolve(root,'runtime'));
 const standalone=output===resolve(root,'runtime');
 const paired=standalone&&commonAvailable&&existsSync(mp);
 const build=resolve(process.env.TH19_BUILD_DIR||resolve(root,'web/artifacts/sdl3'));
 await buildRuntime({sources,build,output,paired,multiplayer,debug,packageOnly:args.includes('--package-only')});
}

export async function buildRuntime({sources,build,output,paired=false,multiplayer=false,debug=false,packageOnly=false}){
 const variant=multiplayer?'multiplayer':'normal',includeFrames=multiplayer||paired;
 let loader=resolve(build,'th19.mjs');
 if(!packageOnly){
  const candidates=[process.env.TH19_EMSDK,process.env.EMSDK,resolve(root,'../../toolchains/emsdk'),resolve(root,'tools/emsdk')].filter(Boolean).map(p=>resolve(p));
  let sdk,compiler;
  for(const candidate of candidates){const found=['upstream/emscripten/emcc.py','install/emscripten/emcc.py','emscripten/emcc.py','emcc.py'].map(p=>resolve(candidate,p)).find(existsSync);if(found){sdk=candidate;compiler=found;break;}}
  if(!compiler)throw Error('Emscripten SDK not found. Set TH19_EMSDK or EMSDK.');
  const env={...process.env,EMSDK:sdk,EMCC_CORES:process.env.EMCC_CORES||process.env.TH_BUILD_JOBS||'4'};
  const config=process.env.TH19_EM_CONFIG||process.env.EM_CONFIG||(existsSync(resolve(sdk,'.emscripten'))?resolve(sdk,'.emscripten'):null);
  if(config)env.EM_CONFIG=config;
  const python=process.env.TH19_PYTHON||process.env.TH_PYTHON||process.env.EMSDK_PYTHON||(process.platform==='win32'?'python':'python3');
  mkdirSync(build,{recursive:true});
  const compile=parameters=>new Promise((accept,reject)=>{
   const child=spawn(python,[compiler,...parameters],{cwd:root,env,windowsHide:true,stdio:'inherit'});
   child.once('error',reject);
   child.once('exit',code=>code===0?accept():reject(Error('TH19 compilation failed: '+code)));
  });
  await compile([...compilerFlags(debug),...sources,'-o',loader]);
  // A standalone distribution includes both HTML pages. A normal-only source
  // checkout can still emit its isolated game without the multiplayer files.
  if(includeFrames||(process.env.TH19_BUILD_DIR&&frameFiles.every(file=>existsSync(file)))){
   const inputs=frameInputId();
   await compile([...frameFlags,'-I'+resolve(common,'include'),...frameSources,'-o',resolve(build,frameName)]);
   if(inputs!==frameInputId())throw Error('TH19 frame inputs changed during compilation');
   writeFileSync(resolve(build,receiptName),JSON.stringify(frameReceipt(build,inputs))+'\n');
  }
 }else if(!existsSync(loader))loader=resolve(root,'runtime/th19.mjs');
 const frameId=includeFrames?verifyFrames(dirname(loader)):null;
 if(!includeFrames&&existsSync(resolve(output,frameName)))
  throw Error('Use a separate ordinary TH19 output directory without a multiplayer frame module');
 mkdirSync(output,{recursive:true});
 const shellDirectory=resolve(root,'web/sdl-runtime');
 const names=['resource-integrity.mjs','shell.mjs','managed.css','keyboard.mjs','netplay.mjs','peer-socket.mjs','frame-asset.mjs','rollback-session.mjs','native-adapter.mjs','th19-recording.mjs','replay-session.mjs','directory-keyboard.mjs','keyboard-owners.mjs','keyboard-input-bridge.mjs'];
 for(const name of names){
  const target=resolve(output,name);
  if(!includeFrames&&name==='frame-asset.mjs')writeFileSync(target,'export const frameAsset = null;\n');
  else copyFileSync(resolve(shellDirectory,name),target);
 }
 let html=readFileSync(resolve(shellDirectory,'managed.html'),'utf8').replace('content="normal"',`content="${variant}"`);
 writeFileSync(resolve(output,'th19.html'),html);
 if(!multiplayer&&paired)writeFileSync(resolve(output,'th19-multiplayer.html'),html.replace('content="normal"','content="multiplayer"'));
 const programs=['th19.mjs','th19.wasm',...(includeFrames?[frameName]:[])];
 for(const name of programs){const source=resolve(dirname(loader),name),target=resolve(output,name);if(source!==target)copyFileSync(source,target);}
 const buildInputs=[...names,...programs].map(name=>[name,sha256(readFileSync(resolve(output,name)))]);
 const buildId=sha256(JSON.stringify(buildInputs));
 const programHashes=new Map(buildInputs);
 const manifest={game:'th19',product:multiplayer?'th19mp':'th19',protocol:'eagler-touhou/1',variant,
  profile:multiplayer?'multiplayer':'production',buildId,...(frameId?{frameId}:{}),
  execution:{sha256:programHashes.get('th19.wasm'),loaderSha256:programHashes.get('th19.mjs')},
  features:{thprac:false,languages:false,focusHitbox:false,multiplayer}};
 writeFileSync(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
 const artifacts=['th19.html',...names,...programs,'manifest.json',...(!multiplayer&&paired?['th19-multiplayer.html']:[])];
 const files=Object.fromEntries(artifacts.map(name=>{const bytes=readFileSync(resolve(output,name));return [name,{bytes:bytes.length,sha256:sha256(bytes)}];}));
 writeFileSync(resolve(output,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',game:'th19',variant,files},null,2)+'\n');
 console.log(JSON.stringify({output,variant,files:Object.keys(files),wasm:files['th19.wasm'].sha256}));
}
if(import.meta.main)await main();
