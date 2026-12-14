import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {ThArchive} from '../web/archive.mjs';
import {bankList} from '../web/original-code.mjs';
import {readScene,installScene} from '../web/scene-loader.mjs';
import {decodeReplay} from '../web/replay-codec.mjs';
import {decodeScore,encodeScore} from '../web/score-codec.mjs';
import {scoreStatistics} from '../web/launcher-statistics.mjs';
import {savePath} from '../web/host-files.mjs';

const options=new Map();
for(const argument of process.argv.slice(2)) {
  const match=/^--(data|score|replay|baseline)=(.+)$/.exec(argument);
  if(!match||options.has(match[1]))throw Error(`Invalid argument: ${argument}`);
  options.set(match[1],resolve(match[2]));
}
if(['data','score','replay','baseline'].some(key=>!options.has(key)))throw Error('Usage: node verify-core.mjs --data=th143.dat --score=scoreth143.dat --replay=sample.rpy --baseline=baseline-runtime.mjs');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const scoreBytes=await readFile(options.get('score')),score=decodeScore(scoreBytes);
assert.deepEqual(decodeScore(encodeScore(score)).payload,score.payload);
assert.equal(scoreStatistics(score).progress.length,75);
for(const path of ['../scoreth143.dat','replay/../../x.rpy','/savesth143/../../x.rpy','other.dat'])assert.throws(()=>savePath(path));
const archive=new ThArchive(new Uint8Array(await readFile(options.get('data'))));
const replayBytes=await readFile(options.get('replay')),record=decodeReplay(replayBytes),modules=[];
for(const script of [options.get('baseline'),resolve(import.meta.dirname,'../web/runtime.mjs')]) {
  const create=(await import(pathToFileURL(script).href)).default;
  const binary=new WebAssembly.Module(await readFile(script.replace(/\.mjs$/,'.wasm')));
  const m=await create({instantiateWasm(imports,receive){const instance=new WebAssembly.Instance(binary,imports);receive(instance);return instance.exports;}});
  const scene=await readScene(name=>archive.read(name),record.day,record.scene,{story:false});
  for(const bank of [...bankList,...scene.banks]){const bytes=archive.read(bank.name),p=m._malloc(bytes.length);m.HEAPU8.set(bytes,p);assert(m._boot_load(bank.slot,p,bytes.length));m._free(p);}
  installScene(m,scene);m._boot_start();m._boot_resources_ready();m._stage_story_mode(0);
  const p=m._malloc(record.body.length);m.HEAPU8.set(record.body,p);assert(m._stage_replay_load(p,record.body.length));m._free(p);assert(m._stage_start(record.day,record.scene));modules.push(m);
}
const frames=record.records.length/3-1;
for(let frame=0;frame<frames;frame++) {
  const states=modules.map(m=>{m._stage_input(0);m._boot_step(0);return {commands:m._boot_commands(),state:Array.from(m.HEAP32.subarray(m._stage_state()/4,m._stage_state()/4+12)),ui:Array.from(m.HEAP32.subarray(m._stage_ui_state()/4,m._stage_ui_state()/4+11))};});
  assert.deepEqual(states[1],states[0],`Gameplay/HUD/draw count at frame ${frame}`);
}
console.log(JSON.stringify({scoreRoundtrip:true,scoreScenes:75,scoreSha256:digest(scoreBytes),replaySha256:digest(replayBytes),day:record.day+1,scene:record.scene+1,frames,pass:true},null,2));
