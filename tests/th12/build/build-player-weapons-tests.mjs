import {testFile, artifact} from '../port.mjs';
import {compile, runtimeSources} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('player-weapons-tests'),{recursive:true});
const names=['test_reset','test_query','test_update','test_state','test_count','test_rng_seed','test_rng_calls','test_source_reset','test_source_tick','test_source','test_source_damage','test_cadence','test_rect','test_marisa_b_damage','test_marisa_b_area','test_leaf_begin','test_leaf_tick','test_leaf_state','test_sanae_b_radius','test_marisa_a_damage','test_marisa_a_area'];
names.push('test_reimu_a_beam_begin','test_reimu_a_beam_tick','test_reimu_a_beam_state','test_reimu_a_emitter_begin','test_reimu_a_emitter_tick','test_reimu_a_emitter_state');
names.push('test_reimu_b_begin','test_reimu_b_tick','test_reimu_b_state');
names.push('test_sanae_a_damage','test_sanae_a_begin','test_bomb_tick','test_reimu_b_explosion');
names.push('test_effect_restart');
names.push('test_leaf_order_begin','test_leaf_order_tick','test_leaf_order_state');
const r=compile([testFile('fixtures/player-weapons.cpp'),...runtimeSources(),'-std=c++20','-O2','-o',artifact('player-weapons-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8','HEAPF32'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
