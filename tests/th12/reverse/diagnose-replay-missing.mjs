import {verifierPaths} from '../../replay/th12/config.mjs';
import {root,entry} from '../port.mjs';
// Candidate diagnostics only. No replay rewriting or accepted-golden output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {initializeCandidate,restoreStage,state} from '../../replay/th12/capture-candidate.mjs';
const paths=verifierPaths();
const {parseReplay,replayInputEnded}=await import(new URL('src/replay.mjs',entry));
const output=process.argv[2]??path.join(root,'artifacts/reverse/replay-missing-before.json');
const manifest=JSON.parse(fs.readFileSync(paths.corpus));
if(!manifest.fixtures?.length)throw Error('No replay fixtures found');
// Pin one binary in memory: a concurrent root build cannot silently change
// the candidate between stage entries in this diagnostic.
const wasmBinary=fs.readFileSync(paths.runtime.replace(/\.mjs$/,'.wasm'));
const wasmSha256=crypto.createHash('sha256').update(wasmBinary).digest('hex');
fs.mkdirSync(path.dirname(output),{recursive:true});
const rows=[];
for(const fixture of manifest.fixtures){
  const raw=fs.readFileSync(path.join(paths.replays,fixture.id));
  if(crypto.createHash('sha256').update(raw).digest('hex')!==fixture.sha256)throw Error('Corpus identity mismatch: '+fixture.id);
  const replay=parseReplay(raw);
  for(const stage of replay.stages){
    const c=await initializeCandidate(stage.number,{wasmBinary,paths});restoreStage(c,replay,stage);
    const first=new Map(),previous=new Uint32Array(1024);
    let processed=0,ended=0;
    const capture=(inputFrame)=>{
      const missing=new Uint32Array(c.HEAPU8.buffer,c._th12_unsupported(),1024);
      const changes=[];
      for(let op=0;op<1024;op++)if(missing[op]>previous[op]&&!first.has(op))changes.push(op);
      if(changes.length){const snapshot=state(c);for(const opcode of changes)first.set(opcode,{opcode,inputFrame,logicFrame:snapshot.frame,count:missing[opcode],runtimeFaults:snapshot.runtimeFaults,ecl:snapshot.ecl.map(e=>({enemy:e.enemy,routine:e.routine,byteOffset:e.byteOffset,time:e.time})),enemies:snapshot.enemies.map(e=>({id:e.id,position:e.position}))});}
      previous.set(missing);
    };
    capture(-1);
    for(;processed<stage.frames;processed++){
      const input=replay.input(stage.number,processed);if(replayInputEnded(input))break;
      c._th12_tick(input.held,input.pressed);capture(processed);
      const h=new Float32Array(c.HEAPU8.buffer,c._th12_hud(),c._th12_hud_size());
      ended=h[13];if(ended){processed++;break;}
    }
    const unimplemented=Object.fromEntries([...previous].map((n,i)=>[i,n]).filter(([,n])=>n));
    const row={id:fixture.id,stage:stage.number,processed,ended,inputFrames:stage.frames,first:[...first.values()],unimplemented};rows.push(row);
    console.log(JSON.stringify({...row,first:row.first.map(({opcode,inputFrame})=>({opcode,inputFrame}))}));
    fs.writeFileSync(output,JSON.stringify({schema:'th12-replay-missing-diagnostic/1',wholeGameOracle:false,wasmSha256,fixtureCount:manifest.fixtures.length,limitations:['candidate-only replay execution; a reached end or clean unsupported count is not native Replay acceptance'],rows},null,2)+'\n');
  }
}
