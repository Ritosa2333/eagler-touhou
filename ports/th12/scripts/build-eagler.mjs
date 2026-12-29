// Main station source-build entry. The multiplayer directory keeps its own owner.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {practiceBuild} from './practice-build.mjs';
import {practiceEnabled,practiceUi,sdlBuildInputs} from './sdl-build-inputs.mjs';
const root=path.resolve(import.meta.dirname,'..');
function walk(directory){return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry=>entry.isDirectory()?walk(path.join(directory,entry.name)):[path.join(directory,entry.name)]);}
if(process.argv.includes('--print-inputs')){
  const practice=practiceEnabled?practiceBuild(root):null;
  const files=[...Object.keys(sdlBuildInputs(root)).map(name=>path.resolve(root,name)),
    ...walk(path.join(root,'src')).filter(file=>/\.(?:mjs|js|bin)$/.test(file)),
    ...['site/game-sdl.mjs','site/sdl.html','scripts/build-eagler.mjs','scripts/practice-build.mjs','scripts/package-eagler.mjs','scripts/package-sdl.mjs'].map(name=>path.join(root,name))];
  const inputs=Object.fromEntries([...new Set(files)].sort().map(file=>{const bytes=fs.readFileSync(file);return [path.relative(root,file).split(path.sep).join('/'),{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}];}));
  const translationUnits=[
    ...Object.keys(inputs).filter(name=>/^(src\/game|portable\/sdl)\/[^/]+\.cpp$/.test(name)&&name!=='portable/sdl/Memory.cpp'),
    ...Object.keys(inputs).filter(name=>name.endsWith('/src/io/Tha1Archive.cpp')),
    'src/wasm/Exports.cpp',
    ...(practice?[practiceUi,...practice.sources.map(file=>path.relative(root,file).split(path.sep).join('/'))]:[]),
  ];
  const compilerFlags=['-std=c++20','-O3','-ffp-contract=off','-DTH12_SDL_HOST=1',...(practice?.defines??[]),'-sENVIRONMENT=web'];
  const data=JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:'th12',translationUnits,inputs,compilerFlags},null,2)+'\n';
  await new Promise((resolve,reject)=>process.stdout.write(data,error=>error?reject(error):resolve()));
}else{
  for(const [script,args]of [['build-sdl.mjs',['--web',...(process.env.TH12_SDL_BUILD_DIRECTORY?['--build-dir='+process.env.TH12_SDL_BUILD_DIRECTORY]:[])]],['package-eagler.mjs',[]]]){
    const result=spawnSync(process.execPath,[path.join(import.meta.dirname,script),...args],{cwd:root,stdio:'inherit',windowsHide:true,env:process.env});
    if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);
  }
}
