import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openRuntime,loadBanks} from './scene-test-runtime.mjs';
import {createHash} from 'node:crypto';
import {ThArchive} from '../../ports/th143/web/archive.mjs';
import {installScene} from '../../ports/th143/web/scene-loader.mjs';
import {decodeReplay} from '../../ports/th143/web/replay-codec.mjs';
import {decodeScore,encodeScore} from '../../ports/th143/web/score-codec.mjs';
import {scoreStatistics} from '../../ports/th143/web/launcher-statistics.mjs';
import {savePath} from '../../ports/th143/web/host-files.mjs';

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
const candidate=resolve(import.meta.dirname,'../../ports/th143/web/runtime.mjs');
assert.notEqual(options.get('baseline'),candidate,'Pass an independent baseline runtime');
for(const script of [options.get('baseline'),candidate]) {
  const m=await openRuntime(script);
  const scene=await loadBanks(m,archive,record.day,record.scene);
  installScene(m,scene);m._boot_start();m._boot_resources_ready();m._stage_story_mode(0);
  const p=m._malloc(record.body.length);m.HEAPU8.set(record.body,p);assert(m._stage_replay_load(p,record.body.length));m._free(p);assert(m._stage_start(record.day,record.scene));modules.push(m);
}
const frames=record.records.length/3-1;
assert(Number.isInteger(frames)&&frames>0,'Replay has no complete frames');
for(let frame=0;frame<frames;frame++) {
  const states=modules.map(m=>{m._stage_input(0);m._boot_step(0);return {commands:m._boot_commands(),state:Array.from(m.HEAP32.subarray(m._stage_state()/4,m._stage_state()/4+12)),ui:Array.from(m.HEAP32.subarray(m._stage_ui_state()/4,m._stage_ui_state()/4+11))};});
  assert.deepEqual(states[1],states[0],`Gameplay/HUD/draw count at frame ${frame}`);
}
console.log(JSON.stringify({scoreRoundtrip:true,scoreScenes:75,scoreSha256:digest(scoreBytes),replaySha256:digest(replayBytes),day:record.day+1,scene:record.scene+1,frames,pass:true},null,2));
