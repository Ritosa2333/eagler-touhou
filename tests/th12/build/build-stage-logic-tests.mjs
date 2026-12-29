import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('stage-logic-tests'),{recursive:true});
const names=['stage_load','stage_reset','stage_tick','stage_camera','stage_state','stage_label','malloc','free'];
const r=compile([testFile('fixtures/stage-logic.cpp'),'-std=c++20','-O2','-o',artifact('stage-logic-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
