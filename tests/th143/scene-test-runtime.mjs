import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ThArchive} from '../../ports/th143/web/archive.mjs';
import {bankList} from '../../ports/th143/web/original-code.mjs';
import {readScene,installScene} from '../../ports/th143/web/scene-loader.mjs';

export async function openRuntime(script) {
 const {default:create}=await import(pathToFileURL(script));
 const binary=new WebAssembly.Module(await readFile(script.replace(/\.mjs$/,'.wasm')));
 return create({instantiateWasm(imports,receive){
  const instance=new WebAssembly.Instance(binary,imports);
  receive(instance,binary);
  return instance.exports;
 }});
}

export async function loadBanks(m,archive,day,scene) {
 const data=await readScene(name=>archive.read(name),day,scene,{story:false});
 for(const bank of [...bankList,...data.banks]){
  const bytes=archive.read(bank.name),p=m._malloc(bytes.length);
  try{m.HEAPU8.set(bytes,p);assert(m._boot_load(bank.slot,p,bytes.length)>0,bank.name);}finally{m._free(p);}
 }
 return data;
}

// Use a locally supplied retail archive; test data is never bundled.
export async function loadSceneTest(day,scene,{seed}={}) {
 const options=new Map();
 for(const argument of process.argv.slice(2)){
  const match=/^--(data|runtime)=(.+)$/.exec(argument);
  assert(match&&!options.has(match[1]),`Invalid argument: ${argument}`);
  options.set(match[1],resolve(match[2]));
 }
 assert(options.has('data')&&options.has('runtime'),
  'Usage: node tests/th143/check_*.mjs --data=/path/to/th143.dat --runtime=OUTPUT_DIRECTORY from tests/th143/build-scenes.py');
 const archive=new ThArchive(new Uint8Array(await readFile(options.get('data'))));
 const m=await openRuntime(resolve(options.get('runtime'),'runtime.mjs'));
 assert(m._scene_restore_progress && m._scene_protect_player && m._stage_parity_entities,
  'Use the runtime built with tests/th143/build-scenes.py');
 const data=await loadBanks(m,archive,day,scene);
 assert(m._scene_restore_progress());m._boot_start();m._boot_resources_ready();
 installScene(m,data);m._stage_story_mode(0);m._stage_replay_clear();
 if(seed!==undefined)m._stage_seed(seed);
 assert(m._stage_start(day,scene));m._scene_protect_player();m._stage_input(0);
 return {m,archive,data};
}
