// Main station source-build entry. The multiplayer directory keeps its own owner.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';
import {sdlBuildInputs} from './sdl-build-inputs.mjs';
const root=path.resolve(import.meta.dirname,'..');
function walk(directory){return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry=>entry.isDirectory()?walk(path.join(directory,entry.name)):[path.join(directory,entry.name)]);}
if(process.argv.includes('--print-inputs')){
  const common=path.resolve(process.env.EAGLER_COMMON_ROOT??path.join(root,'../../common'));
  const files=[...Object.keys(sdlBuildInputs(root,common)).map(name=>path.resolve(root,name)),
    ...walk(path.join(root,'src')).filter(file=>/\.(?:mjs|js|bin)$/.test(file)),
    ...['site/game-sdl.mjs','site/sdl.html','scripts/build-eagler.mjs','scripts/package-eagler.mjs','scripts/package-sdl.mjs'].map(name=>path.join(root,name))];
  const inputs=Object.fromEntries([...new Set(files)].sort().map(file=>{const bytes=fs.readFileSync(file);return [path.relative(root,file).split(path.sep).join('/'),{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}];}));
  const hud=webRoomHudBuild(common,root);
  const translationUnits=[...[...hud.sources,...hud.imguiSources].map(f=>path.relative(root,f).split(path.sep).join('/')),...fs.readdirSync(path.join(root,'src/game')).filter(n=>n.endsWith('.cpp')).map(n=>'src/game/'+n),'src/wasm/MultiplayerExports.cpp',...walk(path.join(root,'src/multiplayer')).filter(f=>f.endsWith('.cpp')).map(f=>path.relative(root,f).split(path.sep).join('/')),
    ...[path.join(common,'src/io/Tha1Archive.cpp'),path.join(common,'platform/web/netplay/BrowserPeerTransport.cpp'),...files.filter(file=>path.dirname(file)===path.join(common,'core/netplay'))].filter(f=>f.endsWith('.cpp')).map(f=>path.relative(root,f).split(path.sep).join('/')),
    'src/wasm/Exports.cpp',...fs.readdirSync(path.join(root,'portable/sdl')).filter(n=>n.endsWith('.cpp')&&n!=='Memory.cpp').map(n=>'portable/sdl/'+n)];
  const data=JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:'th12mp',translationUnits,inputs,compilerFlags:['-std=c++20','-O3','-ffp-contract=off','-DEAGLER_WEB_ROOM_HUD=1','-DIMGUI_IMPL_OPENGL_ES3','-DTH12_MULTIPLAYER=1','-DTH12_SDL_HOST=1','-sENVIRONMENT=web']},null,2)+'\n';
  await new Promise((resolve,reject)=>process.stdout.write(data,error=>error?reject(error):resolve()));
}else{
  for(const [script,args]of [['build-sdl.mjs',['--web',...(process.env.TH12_SDL_BUILD_DIRECTORY?['--build-dir='+process.env.TH12_SDL_BUILD_DIRECTORY]:[])]],['package-eagler.mjs',[]]]){
    const result=spawnSync(process.execPath,[path.join(import.meta.dirname,script),...args],{cwd:root,stdio:'inherit',windowsHide:true,env:process.env});
    if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);
  }
}
