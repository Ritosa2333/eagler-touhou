import {testFile, artifact} from '../port.mjs';
import {compile, runtimeSources} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';
fs.mkdirSync(artifact('enemy-order-tests'),{recursive:true});
const names=['enemy_order_reset','enemy_order_load','enemy_order_load_bank','enemy_order_origin','enemy_order_boss','enemy_order_spawn','enemy_order_pass','enemy_order_state','enemy_order_state_size','enemy_order_unsupported'];
const r=compile([testFile('fixtures/enemyOrderHarness.cpp'),...runtimeSources(),'-std=c++20','-O2','-o',artifact('enemy-order-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify([...names.map(n=>'_'+n),'_malloc','_free']),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
