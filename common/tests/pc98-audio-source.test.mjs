import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractOriginalEffectBank, extractOriginalPmd} from '../families/pc98/pmd-archives.mjs';

test('a new disk supplies its own directory reader', () => {
  const source = { *entries(){yield ['mock.efc',Uint8Array.of(9)];} };
  assert.deepEqual(extractOriginalEffectBank(source,{}).bytes,Uint8Array.of(9));
  assert.equal(extractOriginalPmd(source,{}).size,0);
});
