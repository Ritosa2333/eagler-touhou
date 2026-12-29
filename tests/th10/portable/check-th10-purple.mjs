import {root, fixture, emcc, includes} from './paths.mjs';
// Native replay checks; browser/device evidence is separate.
import {mkdirSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const upstream=process.argv.slice(2).find(arg=>arg!=='--multiplayer');
const out=resolve(root,'web/artifacts/purple-check');mkdirSync(out,{recursive:true});
const temporary=resolve(out,'temp');mkdirSync(temporary,{recursive:true});
function run(cmd,args){const r=spawnSync(cmd,args,{cwd:root,env:{...process.env,TEMP:temporary,TMP:temporary},encoding:'utf8',windowsHide:true});if(r.error||r.status)throw r.error??Error(r.stdout+r.stderr);return r.stdout;}
if(upstream)run(process.execPath,['portable/generate-thprac.mjs',resolve(upstream),'--check']);
run(process.env.TH_PYTHON||'python',[emcc(),...includes,'-O2','-std=c++17','-sDEFAULT_TO_CXX=1',fixture('check-th10-thprac.cpp'),'web/cpp/game/PracticeConfig.cpp','-sENVIRONMENT=node','-sEXIT_RUNTIME=1','-o',resolve(out,'replay.cjs')]);
run(process.execPath,[resolve(out,'replay.cjs')]);
const report={passed:true,generatedPatchesChecked:!!upstream,replayRoundTrip:true,touchReplayCoexistence:true,inputFiltersAndRetry:true,browser:'separate-check-purple-browser-and-matrix',device:'not-run'};
writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
