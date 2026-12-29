import {compileWasm, runWasm, stageSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('three-fairy StageWorld wiring: 613 restart, HP0 continuation and owner release',()=>{
  const fixtures=readReport('thirdstage-boss-fixtures.json');
  assert.equal(fixtures.executable.sha256,fixtures.executable.sha256After);
  assert.equal(fixtures.code.handlers['613'],'0x41c42f');
  assert.ok(fixtures.routes.every(route=>route.chainA.some(event=>event.opcode===613&&event.argument===1)));
  const output = compileWasm([path.join(import.meta.dirname, 'multi-boss-world.cpp'), ...stageSources], ['-fexceptions', '-sALLOW_MEMORY_GROWTH=1']);
  const run = runWasm(output);
  assert.match(run,/PASS three-fairy cross-Boss sync, HP0 continuation and owner release/);
});
