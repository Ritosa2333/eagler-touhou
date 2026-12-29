import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('spell-tests'),{recursive:true});
const names=['spell_reset','spell_start','spell_survival','spell_prepare','spell_tick','spell_loss','spell_end','spell_snapshot','spell_ring','spell_text','spell_decrypt','spell_title','spell_card'];
names.push('spell_attempts','spell_retry','spell_bindings','spell_digits');
const r=compile([testFile('fixtures/spell.cpp'),'-std=c++20','-O2','-o',artifact('spell-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8'])], 'inherit');
if(r.status!==0)process.exit(r.status||1);
