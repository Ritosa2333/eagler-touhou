import {roomHudFiles,roomHudModule} from '../../../common/tools/web-room-hud.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const multiplayer=process.argv.includes('--multiplayer');
const root=resolve(import.meta.dirname,'..'),runtime=resolve(root,'web/sdl-runtime'),built=process.env.EAGLER_RUNTIME_BUILD_DIR?resolve(process.env.EAGLER_RUNTIME_BUILD_DIR):resolve(root,multiplayer?'web/artifacts/sdl3-multiplayer':'web/artifacts/sdl3');
const out=process.env.EAGLER_RUNTIME_OUTPUT?resolve(process.env.EAGLER_RUNTIME_OUTPUT):resolve(root,multiplayer?'build-eagler-multiplayer':'build-eagler');
const common=resolve(process.env.EAGLER_COMMON_ROOT||resolve(root,'../../common'));
const {createCp932Map}=await import(pathToFileURL(resolve(common,'tools/cp932.mjs')));
const hash=b=>createHash('sha256').update(b).digest('hex'),build=JSON.parse(readFileSync(resolve(built,'build.json'),'utf8'));
if(!!build.multiplayer!==multiplayer)throw Error('Runtime variant mismatch');
if(!build.completeGame||!build.eagler||!Number.isFinite(Date.parse(build.builtAt)))throw Error('Build --release --eagler first');
for(const [path,h] of Object.entries({...build.sources,...build.headers}))if(hash(readFileSync(resolve(root,path)))!==h)throw Error('Stale Runtime source: '+path);
const wasm=readFileSync(resolve(built,'th075.wasm'));if(hash(wasm)!==build.sha256)throw Error('Wasm hash mismatch');
for(const {name} of WebAssembly.Module.exports(new WebAssembly.Module(wasm)))if(/th075_probe/.test(name))throw Error('Diagnostic Wasm cannot be published');
const names=['th075.html','manifest.json','runtime-crash-reporter.js','crash-code-identities.json','shell.mjs','managed.css','keyboard.mjs','directory-keyboard.mjs','display.mjs','content-bundle.mjs','save-sync.mjs','local-replay.mjs','local-replay-native.mjs',...(multiplayer?['multiplayer.mjs','adonis-calibration.mjs']:[]),'th075.mjs','th075.wasm','fonts/cp932.bin'];
const hudFiles=multiplayer?roomHudFiles(common):new Map();
names.push(...hudFiles.keys());
if(existsSync(out))for(const path of readdirSync(out,{recursive:true})){const name=path.replaceAll('\\','/');if(![...names,'fonts','runtime-files.json'].includes(name))throw Error('Unexpected Runtime file: '+name);}
mkdirSync(out,{recursive:true});const put=(name,bytes)=>{const path=resolve(out,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);};
const version=(multiplayer?'1.0.4-eagler-mp-':'1.0.4-eagler-')+build.sha256.slice(0,12);
put('runtime-crash-reporter.js',readFileSync(resolve(common,'browser/runtime-crash-reporter.js')));
put('th075.html',readFileSync(resolve(runtime,'managed.html'),'utf8').replace('<head>','<head><script src="runtime-crash-reporter.js"></script><meta name="eagler-data-provider" content="retail-memory">').replace('src="managed.mjs"','src="shell.mjs"'));
for(const [name,source] of hudFiles)put(name,roomHudModule(source));
put('shell.mjs',readFileSync(resolve(runtime,'shell.mjs'),'utf8')
  .replace('/*TH075_ROOM_HUD*/null',multiplayer?"(await import('./room-hud-bridge.mjs')).createRoomHudBridge":'null')
  .replace("/*TH075_EAGLER_BUILD*/{version:'development',completeGame:false}",JSON.stringify({version,completeGame:true,multiplayer,builtAt:build.builtAt,wasmSha256:build.sha256})));
for(const name of ['managed.css','keyboard.mjs','directory-keyboard.mjs','display.mjs','save-sync.mjs'])put(name,readFileSync(resolve(runtime,name)));
for(const name of ['local-replay.mjs','local-replay-native.mjs'])put(name,readFileSync(resolve(common,'browser',name)));
put('content-bundle.mjs',readFileSync(resolve(root,'../../common/formats/th075-content.mjs')));
if(multiplayer){put('multiplayer.mjs',readFileSync(resolve(runtime,'multiplayer.mjs')));put('adonis-calibration.mjs',readFileSync(resolve(common,'browser/adonis-calibration.mjs')));}
put('fonts/cp932.bin',createCp932Map());
put('th075.mjs',readFileSync(resolve(built,'th075.mjs')));put('th075.wasm',wasm);
put('manifest.json',JSON.stringify({game:'th075',protocol:'eagler-touhou/1',adapter:'sdl3-eagler',profile:'production',multiplayer,version,builtAt:build.builtAt,features:{thprac:false,languages:true,focusHitbox:false},music:['ogg','none'],execution:{kind:build.kind,sha256:build.sha256}},null,2)+'\n');
const codeFiles=['th075.wasm','th075.mjs','shell.mjs',...(multiplayer?['multiplayer.mjs']:[])].map(path=>{
  const bytes=readFileSync(resolve(out,path));
  return {path,bytes:bytes.length,sha256:hash(bytes)};
});
put('crash-code-identities.json',JSON.stringify({files:codeFiles},null,2)+'\n');
const files=Object.fromEntries(names.map(name=>{const bytes=readFileSync(resolve(out,name));return [name,{bytes:bytes.length,sha256:hash(bytes)}];}));
put('runtime-files.json',JSON.stringify({schema:'eagler-touhou/runtime-directory/1',game:'th075',files},null,2)+'\n');
console.log(JSON.stringify({out,version,files:names.length,wasm:build.sha256}));
