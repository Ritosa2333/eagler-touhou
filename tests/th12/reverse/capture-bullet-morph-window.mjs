import {verifierPaths} from '../../replay/th12/config.mjs';
const paths=verifierPaths();
import {root,entry} from '../port.mjs';
// Read-only candidate window; no original replay or accepted golden changes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const {parseReplay}=await import(new URL('src/replay.mjs',entry));
import {initializeCandidate,restoreStage,state} from '../../replay/th12/capture-candidate.mjs';
const binary=fs.readFileSync(paths.runtime.replace(/\.mjs$/,'.wasm'));
const replay=parseReplay(fs.readFileSync(path.join(paths.replays,'th12_17.rpy')));
const core=await initializeCandidate(2,{wasmBinary:binary});restoreStage(core,replay,replay.stages.find(s=>s.number===2));
const rows=[];
for(let tick=0;tick<=4446;tick++){
 const input=replay.input(2,tick);core._th12_tick(input.held,input.pressed);
 if(tick<4433)continue;
 const s=state(core),bullets=s.bullets.filter(b=>!b.friendly&&[1316,1322].includes(b.physicalSlot));
 const keys=new Set(bullets.map(b=>0x500000000+b.id));
 rows.push({inputTick:tick,bullets,animations:s.animations.nodes.filter(n=>keys.has(n.key))});
}
const output=path.join(root,'artifacts/reverse/candidate-bullet-morph-window.json');
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify({wholeGameOracle:false,wasmSha256:crypto.createHash('sha256').update(binary).digest('hex'),rows},null,2)+'\n');
console.log(output);
