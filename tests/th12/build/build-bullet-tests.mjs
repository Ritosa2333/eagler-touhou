import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('bullet-tests'),{recursive:true});
const names=['test_reset','test_set','test_first','test_initialize','test_tick','test_cancel','test_state','test_active','test_collide','test_current_collision','test_emission'];
const r=compile([testFile('fixtures/bullet.cpp'),'src/game/BulletTargetMotion.cpp','src/game/AnmLogic.cpp','-std=c++20','-O2','-o',artifact('bullet-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8','HEAPF32'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
