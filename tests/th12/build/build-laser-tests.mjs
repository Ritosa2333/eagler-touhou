import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('laser-tests'),{recursive:true});
const names=['test_parameters','test_reset','test_spawn','test_tick','test_clear','test_state','test_query','test_find','test_clear_id','test_events','test_event','test_unsupported','test_extension','test_line','test_factory'];
const r=compile([testFile('fixtures/laserHarness.cpp'),'src/game/Laser.cpp','src/game/LaserCollision.cpp','-std=c++20','-O2','-o',artifact('laser-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8','HEAPF32'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
