// Same runtime ABI and directory layout as ports/th05.
import {coopFiles,practicePointer} from '../../../common/browser/pc98-native/pack-pc98-native.mjs';
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,readdirSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve,relative,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const common=resolve(process.env.EAGLER_COMMON_ROOT??resolve(root,'third_party/eagler-common'));
const out=resolve(root,process.env.TH04_OUTPUT??'artifacts/runtime'), stage=resolve(root,'artifacts/source'),objects=resolve(root,'artifacts/objects');
const walk=path=>readdirSync(path,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(path,e.name)):[resolve(path,e.name)]);
const excluded=new Set(['Game/Game.cpp','gameLib/Window/GameWindow.cpp','gameLib/Graphic/GLContext.cpp','gameLib/Input/KeyInputDI.cpp','gameLib/PMDPlayer/PMDPlayer.cpp','gameLib/SE/SoundEffect.cpp','gameLib/Graphic/PC98Font.cpp','gameLib/CommonFunction/CommonFunctionSystem.cpp']);
const sources=['Game','gameLib','portable'].flatMap(p=>walk(resolve(root,p))).filter(p=>p.endsWith('.cpp')&&!excluded.has(relative(root,p).replaceAll('\\','/')));

sources.push(...['imgui.cpp','imgui_draw.cpp','imgui_tables.cpp','imgui_widgets.cpp'].map(p=>resolve(root,'third_party/imgui',p)));
const sharedHeaders=[resolve(common,'include/eagler/input/BrowserGamepad.hpp'),resolve(common,'browser/browser-gamepad-input.hpp'),resolve(common,'include/eagler/thprac/PracticeMobilePanels.hpp'),resolve(common,'include/eagler/thprac/PracticePointer.hpp')];
const relPath=p=>relative(root,p).replaceAll('\\','/');
const audioSources=['web_opna','opna_chip','pmd_synth'].map(name=>resolve(root,'desktop/'+name+'.cpp'));
const allSources=[...sources,...audioSources].map(relPath);
const nativeHeaders=['opna_chip.hpp','pmd_synth.hpp','efs_beeper.hpp'].map(n=>resolve(root,'desktop',n));
const sharedInputFiles=[practicePointer,...coopFiles].map(name=>resolve(root,'../../common/browser/pc98-native',name));
if(process.argv.includes('--print-inputs')){
  const translationUnits=allSources.slice().sort();
  const names=[...translationUnits,...sharedHeaders.map(relPath),...nativeHeaders.map(relPath),...sharedInputFiles.map(relPath),
    ...['Game','gameLib','portable','third_party/imgui'].flatMap(d=>walk(resolve(root,d)))
       .filter(p=>/\.(h|hpp|inc)$/.test(p)).map(relPath)].sort();
  const inputs=Object.fromEntries(names.map(name=>{
    const data=readFileSync(resolve(root,name));
    return [name,{bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}];
  }));
  console.log(JSON.stringify({schema:'eagler-touhou/runtime-inputs/1',directory:root.split(/[\\/]/).pop(),
    translationUnits,inputs,compilerFlags:['-DTH04_PORTABLE=1','-O2','-std=c++17','-ffp-contract=off','-DIMGUI_DISABLE_WIN32_FUNCTIONS']},null,2));
  process.exit(0);
}
const sdk=process.env.EMSDK;
if(!sdk)throw Error('Set EMSDK to an activated SDK directory');
const compiler=['upstream/emscripten/emcc.py','install/emscripten/emcc.py'].map(p=>resolve(sdk,p)).find(existsSync);
if(!compiler)throw Error('Set EMSDK to an installed Emscripten SDK');
const python=process.env.TH_PYTHON??'python',env={...process.env,EM_CONFIG:process.env.EM_CONFIG??resolve(sdk,'.emscripten'),EMSDK:sdk};
const run=(command,args)=>new Promise((done,reject)=>{const child=spawn(command,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log+=b;process.stdout.write(b);});child.on('error',reject);child.on('exit',code=>code?reject(Error(`${command} failed (${code})\n${log}`)):done());});
mkdirSync(objects,{recursive:true});

await run(process.execPath,['scripts/prepare-source.mjs','--out',stage]);
// Enable the two optional native imports in the staged copy only.
const globals=resolve(stage,'Game/GlobalVariableAndStatistics.cpp');
const staged=readFileSync(globals,'utf8').replace(/#if !defined\(__EMSCRIPTEN__\) && defined\(TH04_PORTABLE\)(?=\s+if \(FILE \*[ms]fp)/g,'#if defined(__EMSCRIPTEN__)')
  .replaceAll('th04_desktop::OpenAssetFile(', 'fopen(');
if ((staged.match(/#if defined\(__EMSCRIPTEN__\)\s+if \(FILE \*[ms]fp = static_cast<FILE\*>\(fopen/g)??[]).length!==2)
  throw Error('Review optional TH04 file imports in staged GlobalVariableAndStatistics.cpp');
writeFileSync(globals,staged);
const flags=['-DTH04_PORTABLE=1','-O2','-g0','-std=c++17','-fexceptions','-fno-strict-aliasing','-ffp-contract=off','-Wno-writable-strings','-Wno-nontrivial-memcall','-Wno-microsoft-extra-qualification','-DIMGUI_DISABLE_WIN32_FUNCTIONS','-DIMGUI_DISABLE_WIN32_DEFAULT_IME_FUNCTIONS','-I'+stage,'-I'+resolve(stage,'portable/shims'),'-I'+resolve(stage,'third_party/imgui'),'-I'+resolve(common,'include'),'-include',resolve(stage,'portable/Platform.hpp')];
const hash=data=>createHash('sha256').update(data).digest('hex');
const headers=[...walk(stage).filter(p=>/\.(h|hpp|inc)$/.test(p)),...sharedHeaders];const identity=hash(JSON.stringify(flags)+hash(readFileSync(compiler))+headers.map(p=>hash(readFileSync(p))).join(''));
if(process.argv.includes('--print-inputs-json')){
  console.log(JSON.stringify({sources:allSources,headers:headers.map(relPath),flags}));
  process.exit(0);
}
const built=[];let cursor=0,complete=0;
await Promise.all(Array.from({length:Math.max(1,Math.min(12,Number(process.env.TH_BUILD_JOBS)||4))},async()=>{while(cursor<sources.length){let i=cursor++;const rel=relative(root,sources[i]),source=resolve(stage,rel),object=resolve(objects,rel.replaceAll(/[\\/.]/g,'_')+'.o'),key=hash(identity+readFileSync(source));built[i]=object;
if(!existsSync(object+'.key')||readFileSync(object+'.key','utf8')!==key){await run(python,[compiler,...flags,'-c',source,'-o',object]);writeFileSync(object+'.key',key);}if(++complete%25===0)console.log(`TH04: ${complete}/${sources.length} compiled`);}}));

const exports=['th04_replay_mask','th04_replay_shot','th05_post_present','th05_motion','malloc','free','th05_pointer','th05_pointer_cancel','th05_mobile_state','th05_tick','th05_display_fps','th05_graphics_stat','th05_initialize','th05_present','th05_replay_save','th05_replay_validate','th05_viewer','th05_input_scene','th05_draw','th05_language_configure','th05_codepage','th05_practice_label','th05_practice_configure','th05_practice_enabled','th05_practice_tool','th05_player_x','th05_player_y','th05_touch_motion','th05_replay_open','th05_replay_frame','th05_replay_stage','th05_step','th05_frame_seconds','th05_alive','th05_scene','th05_ticks','th05_key','th05_clear','th05_focus','th05_options','th05_mouse','th05_shutdown','th05_save'];
mkdirSync(out,{recursive:true});
await run(python,[compiler,...flags,...built,'--no-entry','-sDEFAULT_TO_CXX=1','-sDISABLE_EXCEPTION_CATCHING=0','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web','-sALLOW_MEMORY_GROWTH=1','-sINITIAL_MEMORY=67108864','-sSTACK_SIZE=2097152','-sMAX_WEBGL_VERSION=1','-sFILESYSTEM=1','-lidbfs.js','-sEXPORTED_FUNCTIONS='+exports.map(n=>'_'+n).join(','),'-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,ccall,UTF8ToString','-sASSERTIONS=1','-sEXIT_RUNTIME=0','-o',resolve(out,'th04.mjs')]);
const contentFormat=resolve(root,'../../common/formats/th04-content.mjs');
for(const path of walk(resolve(root,'web'))){
  const name=relative(resolve(root,'web'),path),dest=resolve(out,name);
  mkdirSync(dirname(dest),{recursive:true});
  copyFileSync(name==='th04-content.mjs'?contentFormat:path,dest);
}

if(!process.argv.includes('--engine-only')){
  await run(process.execPath,['scripts/build-audio.mjs']);
  const manifest={game:'th04',protocol:'eagler-touhou/1',version:'1.0.0',architecture:'uth04win-native-cpp',features:{thprac:true,languages:true,focusHitbox:true}};
  writeFileSync(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2));
  const inputs=[...sources,...sharedHeaders,...sharedInputFiles,contentFormat,...walk(resolve(root,'web')),...audioSources,...nativeHeaders,...headers.filter(p=>p.startsWith(stage)).map(p=>resolve(root,relative(stage,p))).filter(existsSync),...['prepare-source','build-eagler','build-audio'].map(p=>resolve(root,'scripts/'+p+'.mjs'))];
  const sourceFiles=Object.fromEntries(inputs.map(p=>[relPath(p),hash(readFileSync(p))]));
  writeFileSync(resolve(out,'build.json'),JSON.stringify({game:'th04',kind:'uth04win-cpp-gles2',protocol:manifest.protocol,builtAt:new Date().toISOString(),diagnostic:false,features:manifest.features,sources:allSources,sourceFiles,sha256:hash(readFileSync(resolve(out,'th04.wasm')))},null,2));
  const notices=[readFileSync(resolve(root,'desktop/opna_chip.hpp'),'utf8').split('#pragma once')[0],
    ...['imgui/LICENSE.txt','eagler-common/LICENSE'].map(p=>readFileSync(resolve(root,'third_party',p),'utf8'))];
  writeFileSync(resolve(out,'NOTICE.txt'), notices.join('\n\n'));
  const names=[...walk(resolve(root,'web')).map(p=>relative(resolve(root,'web'),p).replaceAll('\\','/')),'th04.mjs','th04.wasm','th04-opna.wasm','manifest.json','NOTICE.txt'];
  const files=Object.fromEntries(names.map(name=>{const b=readFileSync(resolve(out,name));return [name,{bytes:b.length,sha256:hash(b)}]}));
  writeFileSync(resolve(out,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',files},null,2));
  console.log('Built',resolve(out,'th04.html'));
  await import('./package-managed.mjs');
}
