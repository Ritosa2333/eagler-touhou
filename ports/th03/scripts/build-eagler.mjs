import {managedMeshFiles, packManagedMesh} from '../../../common/browser/pack-managed-mesh.mjs';
import {compressTh03File} from '../../../launcher/lib/th03-brotli.mjs';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,readdir,copyFile,mkdtemp,rename,rm} from 'node:fs/promises';
import {resolve,dirname,relative,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {printRuntimeInputs} from '../../../tools/build/runtime-inputs.mjs';
import {sharedRuntimeFontPath} from '../../../common/contracts/runtime-fonts.mjs';
import {assertStoryText} from '../../../common/contracts/th03/story-languages.mjs';
import {createCp932Map} from '../../../common/tools/cp932.mjs';
import {replayPatchPath,replayPatchTitleHash,stripReplayPatchPauseLetters} from '../web/native-text-assets.mjs';
import {DATA_SCHEMA,DATA_MAGIC,DATA_LAYOUT_SPEC,obsoleteGlyphAsset} from '../web/managed-data.mjs';
const port=resolve(fileURLToPath(new URL('..',import.meta.url))),repo=resolve(port,'../..');
const args=Object.fromEntries(process.argv.slice(2).map(arg=>{const at=arg.indexOf('=');return [arg.slice(2,at<0?undefined:at),at<0?true:arg.slice(at+1)];}));
const albumPath='bgm/akyu/manifest.json';
const webFiles=['managed-shell.mjs','managed-data.mjs','managed-input.mjs','managed-storage.mjs','managed-room-layout.mjs','managed-native-solo.mjs','managed-native-room.mjs','managed-transport.mjs','native-lockstep.mjs','native-match.mjs','native-match-rollback.mjs','native-room-start.mjs','native-room-rules.mjs','native-rollback.mjs','native-charge-history.mjs','native-versus-pause.mjs','native-versus-input.mjs','native-selection-input-gate.mjs','native-room-selection.mjs','native-confirmed-driver.mjs','native-confirmed-audio.mjs','native-frame-clock.mjs','native-hit-point.mjs','native-music-player.mjs','pmd-player.mjs','pmd-player.wasm','pmd-worklet.js','native-replay-player.mjs','native-room-recorder.mjs','native-room-recorder.worker.mjs','fire-control.js','touch-input.js','netplay/input-transport.js',albumPath];
const commonFiles=['directory-keyboard.mjs','keyboard-input-bridge.mjs','keyboard-owners.mjs','direct-input-bridge.mjs','pc98-game-fps.mjs','pc98-spectator-publisher.mjs','pc98-spectator-channel.mjs','pc98-local-spectator.mjs','pc98-match-index.mjs','playback-clock.mjs'];
const staticRuntimeFiles=[
 ...webFiles.map(name=>[name,resolve(port,'web',name)]),
 ['native-replay.mjs',resolve(repo,'common/formats/th03-replay.mjs')],
 ['native-text-assets.mjs',resolve(repo,'common/formats/th03-content.mjs')],
 ...commonFiles.map(name=>[name,resolve(repo,'common/browser',name)]),
 ['pc98-selection.mjs',resolve(repo,'common/contracts/pc98-selection.mjs')],
 ['story-languages.mjs',resolve(repo,'common/contracts/th03/story-languages.mjs')],
];
if(args['print-inputs']){
 const core=resolve(repo,'tools/ports/th03-native-probe');
 const adapters=(await readdir(core)).filter(name=>/^apply[-_].*\.py$|\.(?:hpp|inc)$/.test(name));
 await printRuntimeInputs({workspace:port,root:port,
  sources:['classic.cpp','visual.cpp'].map(name=>resolve(core,name)),
  headers:[...[...managedMeshFiles,'pack-managed-mesh.mjs'].map(name=>resolve(repo,'common/browser',name)),...staticRuntimeFiles.map(([,source])=>source),...['build-visual.ps1',...adapters].map(name=>resolve(core,name)),
   'scripts/build-eagler.mjs','source-import.json','../../launcher/lib/th03-brotli.mjs','../../tools/build/runtime-inputs.mjs',
   '../../common/contracts/runtime-fonts.mjs','../../common/tools/cp932.mjs','../../launcher/public/assets/fonts/OFL-Unifont.txt'],
  flags:['game=th03','assembly=managed-import','native-core=external-precompiled']});
}
args['native-content'] ||= process.env.TH03_NATIVE_CONTENT;args['native-ui'] ||= process.env.TH03_NATIVE_UI;args['native-build'] ||= process.env.TH03_NATIVE_BUILD;
if(!args['native-content']||!args['native-ui']||!args['native-build'])throw Error('需要指定 --native-content、--native-ui 和 --native-build 或对应 TH03_NATIVE_* 环境变量');
const fontPath=args['native-font']||process.env.TH03_NATIVE_FONT;
if(!fontPath)throw Error('Specify --native-font or TH03_NATIVE_FONT with the shared Unifont OTF');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(dir,prefix=''){const result=[];for(const e of await readdir(dir,{withFileTypes:true})){if(e.isSymbolicLink())throw Error('不支持符号链接');const path=prefix+e.name;if(e.isDirectory())result.push(...await files(join(dir,e.name),path+'/'));else if(e.isFile())result.push(path);}return result.sort();}
async function sameContent(a,b){
 let existing;try{existing=await files(a);}catch(error){if(error.code==='ENOENT')return false;throw error;}
 const generated=await files(b);
 if(existing.length!==generated.length||existing.some((name,index)=>name!==generated[index]))return false;
 for(const name of generated)if(!(await readFile(join(a,name))).equals(await readFile(join(b,name))))return false;
 return true;
}
const cache=resolve(args['output-root']||port,'.cache');await mkdir(cache,{recursive:true});const stage=await mkdtemp(resolve(cache,'native-build-')),output=resolve(stage,'build-eagler'),content=resolve(stage,'content');
try{
 await mkdir(output,{recursive:true});await mkdir(content,{recursive:true});
 const runtime=[];
 for(const [name,source] of staticRuntimeFiles){
  const target=resolve(output,name);
  await mkdir(dirname(target),{recursive:true});
  await copyFile(source,target);runtime.push(name);
 }
 runtime.push(...packManagedMesh(output));
 const font=await readFile(resolve(fontPath));
 const license=args['native-font-license'];
 if(!license&&sharedRuntimeFontPath(hash(font))!=='/unifont.otf')throw Error('Choose the shared Unifont OTF or provide --native-font-license for another font');
 await mkdir(resolve(output,'fonts'),{recursive:true});
 await writeFile(resolve(output,'fonts/game.otf'),font);
 await writeFile(resolve(output,'fonts/cp932.bin'),createCp932Map());
 await copyFile(license?resolve(license):resolve(repo,'launcher/public/assets/fonts/OFL-Unifont.txt'),resolve(output,'fonts/LICENSE.txt'));
 runtime.push('fonts/game.otf','fonts/cp932.bin','fonts/LICENSE.txt');
 const albumSource=args['native-akyu']||process.env.TH03_NATIVE_AKYU;
 const albumRoot=resolve(albumSource||resolve(port,'web/bgm/akyu'));
 if(albumSource||(await readdir(albumRoot)).some(name=>/^\d{2}\.opus$/.test(name))){
  const {tracks}=JSON.parse(await readFile(resolve(output,albumPath),'utf8'));
  await mkdir(resolve(content,'music'));
  for(const {url,bytes,audioSha256} of Object.values(tracks)){
   const name=url.slice('akyu/'.length);
   const audio=await readFile(resolve(albumRoot,name));
   if(audio.length!==bytes||hash(audio)!==audioSha256)throw Error('TH03 Akyu track identity mismatch: '+name);
   await writeFile(resolve(content,'music',name.replace(/\.opus$/,'.ogg')),audio);
  }
 }
 for(const [from,to] of [['classic.js','native-classic.js'],['classic.wasm','native-classic.wasm']]){await copyFile(resolve(args['native-build'],from),resolve(output,to));runtime.push(to);}
 const html='<!doctype html><html><head><meta charset="utf-8"><meta name="eagler-data-provider" content="retail-memory"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#screen{width:100%;height:100%;margin:0;background:#000;overflow:hidden}#canvas{outline:0;width:100%;height:100%;object-fit:contain;image-rendering:pixelated}</style><script type="module" src="managed-shell.mjs"></script></head><body><div id="screen"><canvas id="canvas" width="640" height="400" tabindex="0"></canvas></div></body></html>';
 await writeFile(resolve(output,'th03.html'),html);runtime.push('th03.html');
 const entries=[],payload=[];let offset=0;
 for(const [root,prefix] of [[resolve(args['native-content']),'native-th03/'],[resolve(args['native-ui']),'native-th03/PODDUI/']])for(const name of await files(root)){
  const path=prefix+name;
  if(obsoleteGlyphAsset(path)||/^native-th03\/PODDUI\/(?:unifont\.otf|cp932\.bin)$/.test(path)||args['story-text']&&/^native-th03\/story\/zh-(?:CN|TW)\.t3st$/.test(path))continue;
  let bytes=await readFile(join(root,name));
  if(!bytes.length)continue;
  if(path===replayPatchPath){
   bytes=stripReplayPatchPauseLetters(bytes);
   if(hash(bytes)!==replayPatchTitleHash)throw Error('TH03 requires the authenticated Replay Patch title artwork in AZINN.DAT');
  }
  entries.push({path,bytes:bytes.length,sha256:hash(bytes),offset});payload.push(bytes);offset+=bytes.length;
 }
 if(args['story-text'])for(const locale of ['zh-CN','zh-TW']){
  const bytes=await readFile(resolve(args['story-text'],locale+'.t3st'));
  assertStoryText(bytes,locale);
  entries.push({path:'native-th03/story/'+locale+'.t3st',bytes:bytes.length,sha256:hash(bytes),offset});payload.push(bytes);offset+=bytes.length;
 }
 const manifestBytes=Buffer.from(JSON.stringify({schema:DATA_SCHEMA,game:'th03',files:entries})),header=Buffer.alloc(12);header.write(DATA_MAGIC);header.writeUInt32LE(manifestBytes.length,8);await writeFile(resolve(content,'th03.data'),Buffer.concat([header,manifestBytes,...payload]));
 await compressTh03File(resolve(output,'native-classic.wasm'));await compressTh03File(resolve(content,'th03.data'));
 const identities={};for(const name of runtime.sort()){const bytes=await readFile(resolve(output,name));identities[name]={bytes:bytes.length,sha256:hash(bytes)};}
 await writeFile(resolve(output,'manifest.json'),JSON.stringify({game:'th03',protocol:'eagler-touhou/1',features:{thprac:false,languages:false,focusHitbox:false},files:identities},null,2)+'\n');const m=await readFile(resolve(output,'manifest.json'));identities['manifest.json']={bytes:m.length,sha256:hash(m)};await writeFile(resolve(output,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',files:identities},null,2)+'\n');
 await writeFile(resolve(content,'source.json'),JSON.stringify({schema:'eagler-touhou/pc98-import/1',upstream:'https://github.com/christianazinn/th98port',dataLayout:'sha256-'+hash(JSON.stringify(DATA_LAYOUT_SPEC)),adaptation:'native-th03'},null,2)+'\n');
 const destination=args['output-root']?resolve(args['output-root']):port;
 await mkdir(destination,{recursive:true});
 const unchangedContent=await sameContent(resolve(destination,'content'),content);
 const swaps=[];try{for(const name of unchangedContent?['build-eagler']:['build-eagler','content']){const target=resolve(destination,name),backup=resolve(stage,'previous-'+name);let previous=false;try{await rename(target,backup);previous=true;}catch(error){if(error.code!=='ENOENT')throw error;}const swap={name,target,backup,previous,installed:false};swaps.push(swap);await rename(resolve(stage,name),target);swap.installed=true;}}catch(error){for(const swap of swaps.reverse()){if(swap.installed)await rename(swap.target,resolve(stage,'failed-'+swap.name));if(swap.previous)await rename(swap.backup,swap.target);}throw error;}
 console.log(JSON.stringify({game:'th03',runtimeFiles:runtime.length,contentFiles:entries.length,contentBytes:offset}));
}finally{if(dirname(stage)!==cache||!relative(cache,stage).startsWith('native-build-'))throw Error('Invalid staging directory');await rm(stage,{recursive:true,force:true});}
