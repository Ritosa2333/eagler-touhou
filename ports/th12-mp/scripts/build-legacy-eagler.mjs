import {spawnSync} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {runtimeSources,runtimeSourceFiles} from './runtime-sources.mjs';
const root=path.resolve(import.meta.dirname,'..');
if(process.argv.includes('--print-inputs')){
  const common=path.resolve(process.env.EAGLER_COMMON_ROOT??path.join(root,'../../common'));
  process.env.TH12_THPRAC='0';
  const shared=(folder)=>fs.readdirSync(path.join(common,folder),{withFileTypes:true}).flatMap(e=>e.isDirectory()?shared(folder+'/'+e.name):[path.relative(root,path.join(common,folder,e.name)).split(path.sep).join('/')]);
  const sources=[...runtimeSources(root),...shared('core/netplay').filter(n=>n.endsWith('.cpp')),path.relative(root,path.join(common,'platform/web/netplay/BrowserPeerTransport.cpp')).split(path.sep).join('/'),'src/audio/vorbis-decoder.cpp'];
  const names=[...new Set([...runtimeSourceFiles(root),...sources,...shared('platform/web/netplay'),
    path.relative(root,path.join(common,'platform/JournalMemory.hpp')).split(path.sep).join('/'),...shared('include/eagler/netplay'),...shared('include/eagler/gameplay'),...shared('browser'),
    'third_party/stb_vorbis/stb_vorbis.h',
    'scripts/build-legacy-eagler.mjs'])].sort();
  const inputs=Object.fromEntries(names.map(name=>{const bytes=fs.readFileSync(path.resolve(root,name));
    return [name,{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}];}));
  console.log(JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:'th12mp',
    translationUnits:sources,inputs,compilerFlags:['-std=c++20','-O2','-DTH12_DIAGNOSTIC=0','-DTH12_MULTIPLAYER=1',
      '-sENVIRONMENT=web']},null,2));
  process.exit(0);
}
for(const script of ['build.mjs','build-audio.mjs','package-legacy-eagler.mjs']){
  const result=spawnSync(process.execPath,[path.join(import.meta.dirname,script)],{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,TH12_BROWSER_BUILD:'1',TH12_DIAGNOSTIC:'0',TH12_CORE_OUTPUT_DIR:path.join(root,'site/runtime'),TH12_THPRAC:'0'}});
  if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);
}
