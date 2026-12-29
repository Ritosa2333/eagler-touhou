import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import fs from 'node:fs';import path from 'node:path';

fs.mkdirSync(artifact('message-tests'),{recursive:true});
const names=['malloc','free','test_load','test_start','test_tick','test_state','test_text'];
const result=compile([testFile('fixtures/message.cpp'),'-std=c++20','-O2','-o',artifact('message-tests/core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS='+JSON.stringify(names.map(x=>'_'+x)),'-sEXPORTED_RUNTIME_METHODS='+JSON.stringify(['HEAPU8'])], 'inherit');
if(result.status!==0)process.exit(result.status||1);
