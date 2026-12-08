import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ThArchive} from '../web/archive.mjs';
import {bankList} from '../web/original-code.mjs';
import {readScene,installScene} from '../web/scene-loader.mjs';

// Use a locally supplied retail archive; test data is never bundled.
export async function loadSceneTest(day,scene,{seed,parity=false}={}) {
 const options=new Map();
 for(const argument of process.argv.slice(2)){
  const match=/^--(data|runtime)=(.+)$/.exec(argument);
  assert(match&&!options.has(match[1]),`Invalid argument: ${argument}`);
  options.set(match[1],resolve(match[2]));
 }
 assert(options.has('data'),'Usage: node tools/check_*.mjs --data=/path/to/th143.dat [--runtime=/path/to/runtime-directory]');
 const archive=new ThArchive(new Uint8Array(await readFile(options.get('data'))));
 const directory=options.has('runtime')?pathToFileURL(options.get('runtime')+'/'):new URL('../web/',import.meta.url);
 const {default:create}=await import(new URL('runtime.mjs',directory));
 const binary=new WebAssembly.Module(await readFile(new URL('runtime.wasm',directory)));
 const m=await create({instantiateWasm(imports,receive){const instance=new WebAssembly.Instance(binary,imports);receive(instance,binary);return instance.exports;}});
 if(parity)assert(m._stage_parity_entities,'Build the diagnostic runtime with TH143_PARITY=1 and pass its directory with --runtime=...');
 const data=await readScene(name=>archive.read(name),day,scene,{story:false});
 for(const bank of [...bankList,...data.banks]){
  const bytes=archive.read(bank.name),p=m._malloc(bytes.length);
  try{m.HEAPU8.set(bytes,p);assert(m._boot_load(bank.slot,p,bytes.length)>0,bank.name);}finally{m._free(p);}
 }
 m._boot_test_unlocks(1);m._boot_start();m._boot_resources_ready();
 installScene(m,data);m._stage_story_mode(0);m._stage_replay_clear();
 if(seed!==undefined)m._stage_seed(seed);
 assert(m._stage_start(day,scene));m._stage_test_invulnerable(1);m._stage_input(0);
 return {m,archive,data};
}
