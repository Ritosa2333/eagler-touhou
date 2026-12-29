import {verifierPaths} from '../../replay/th12/config.mjs';
import {root,entry} from '../port.mjs';
// Partial world diagnostics, never a whole-game Replay golden.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const {parseReplay,replayInputEnded}=await import(new URL('src/replay.mjs',entry));
import {initializeCandidate,restoreStage,state} from '../../replay/th12/capture-candidate.mjs';
const paths=verifierPaths();
const argv=process.argv.slice(2);
const inputOnly=argv.includes('--inputs-only'),active=argv.includes('--active');
if(!active&&!inputOnly)throw Error('Select --active or --inputs-only');
const option=(name,fallback)=>{const index=argv.indexOf(name);if(index<0)return fallback;if(!argv[index+1]||argv[index+1].startsWith('--'))throw Error('Missing '+name);return argv[index+1];};
const id=option('--replay','demo2.rpy'),number=Number(option('--stage','1')),requested=Number(option('--frames','600'));
if(path.basename(id)!==id||!Number.isSafeInteger(number)||number<1||number>7||!Number.isSafeInteger(requested)||requested<1||requested>30000)throw Error('Invalid diagnostic replay/stage/frame selection');
const corpus=JSON.parse(fs.readFileSync(paths.corpus)),fixture=corpus.fixtures.find(f=>f.id===id);
if(!fixture)throw Error('Replay is not in the current valid corpus: '+id);
const replayBytes=fs.readFileSync(path.join(paths.replays,id)),digest=crypto.createHash('sha256').update(replayBytes).digest('hex');
if(digest!==fixture.sha256)throw Error('Replay differs from the current corpus: '+id);
const replay=parseReplay(replayBytes),stage=replay.stages.find(s=>s.number===number);
if(!stage)throw Error('Replay does not contain selected stage');
const wasmPath=paths.runtime.replace(/\.mjs$/,'.wasm'),wasmBinary=inputOnly?null:fs.readFileSync(wasmPath),wasmSha256=inputOnly?null:crypto.createHash('sha256').update(wasmBinary).digest('hex');
const core=inputOnly?null:await initializeCandidate(number,{wasmBinary,paths});
if(core)restoreStage(core,replay,stage);
const compact=argv.includes('--compact');
const capture=()=>{
  const snapshot=state(core);if(!compact)return snapshot;
  const keys=(object,names)=>Object.fromEntries(names.filter(key=>key in object).map(key=>[key,object[key]]));
  return {...keys(snapshot,['frame','rng','player','items','economy','stage','lasers','fixtureFlags']),
    ecl:snapshot.ecl.map(e=>keys(e,['enemy','routine','byteOffset','time','calls'])),
    enemies:snapshot.enemies.map(e=>keys(e,['id','position','absolute','relative','life','maxLife','age','phaseAge','flags','lifeFlags','variables','boss','bossSlot','immunity','bodyImmunity','invincible','active','hitbox'])),
    bullets:snapshot.bullets.map(b=>keys(b,['id','physicalSlot','friendly','position','motion','type','color','age','active','weapon','hostile']))};
};
const inputs=[],ticks=[],initial=core?capture():null;
for(let frame=0;frame<Math.min(requested,stage.frames);frame++){
  const input=replay.input(number,frame);if(replayInputEnded(input))break;
  if(inputOnly){inputs.push({frame,...input});continue;}
  core._th12_tick(input.held,input.pressed);const snapshot=capture();
  inputs.push({frame,xFixed:snapshot.player.xFixed,yFixed:snapshot.player.yFixed,power:snapshot.economy.resources[0],rank:snapshot.economy.resources[10],...input});ticks.push(snapshot);
}
if(!inputs.length)throw Error('No replay inputs found for selected stage');
const folder=path.resolve(option('--output-dir',path.join(root,'artifacts/reverse'))),suffix=option('--prefix',id.replace(/\.rpy$/,''));
if(!/^[a-zA-Z0-9_-]+$/.test(suffix))throw Error('Invalid diagnostic output prefix');
const metadata={wholeGameOracle:false,inputOnly,compactCapture:compact,replay:id,replaySha256:digest,wasmSha256,candidateBinaryCapture:inputOnly?null:{pinnedInMemory:true,path:wasmPath,scope:'One immutable Wasm byte buffer captured before initialization; hash identifies these actual executed bytes, even if another build replaces the file later.'},fixtureExecution:inputOnly?null:{mask:0,scope:'Normal active candidate world; no diagnostic suppressions.'},character:replay.character,shot:replay.shot,difficulty:replay.difficulty,stage:number,seed:stage.seed};
fs.mkdirSync(folder,{recursive:true});
const inputOutput=path.join(folder,(active?'world-input-':'enemy-input-')+suffix+'.json'),candidateOutput=path.join(folder,'world-candidate-active-'+suffix+'.json');
fs.writeFileSync(inputOutput,JSON.stringify({...metadata,scope:inputOnly?'Original replay header and held/pressed/released triples; no candidate instance executed. Requires native player.':'Original held/pressed inputs; partial active-world provider, no whole-game acceptance',initial:stage.initial,inputs},null,2)+'\n');
if(!inputOnly){
  // A long active capture can exceed V8's maximum size for one string.
  // Keep the same JSON object/array and number serialization, writing each
  // completed tick separately instead of creating one enormous string.
  const fd=fs.openSync(candidateOutput,'w');
  try{
    const header=JSON.stringify({...metadata,initial});
    fs.writeSync(fd,header.slice(0,-1)+',"ticks":[');
    for(let index=0;index<ticks.length;index++){
      if(index)fs.writeSync(fd,',');
      fs.writeSync(fd,JSON.stringify(ticks[index]));
    }
    fs.writeSync(fd,']}\n');
  }finally{fs.closeSync(fd);}
}
console.log(JSON.stringify({frames:inputs.length,replay:id,stage:number,wasmSha256,inputOutput,candidateOutput:inputOnly?null:candidateOutput}));
