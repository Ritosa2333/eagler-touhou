import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('laser-callback-tests'),{recursive:true});
const names=['callback_input','callback_load','callback_reset','callback_rng','callback_add_laser','callback_add_bullet','callback_run','callback_emissions','callback_emission','callback_shooter','callback_result','callback_unknown','callback_seed','callback_calls','callback_events','callback_event','callback_lasers','target_begin','target_tick','target_integrate','target_state','callback_owner_migration'];
const r=compile([testFile('fixtures/laserCallbackHarness.cpp'),'src/game/Laser.cpp','src/game/LaserEnemyCallbacks.cpp','src/game/BulletTargetMotion.cpp','src/game/AnmLogic.cpp','src/game/AnmScene.cpp','-std=c++20','-O2','-o',artifact('laser-callback-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify([...names.map(x=>'_'+x),'_malloc','_free']),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8','HEAPF32'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
