import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {isSourceDependency,parseMakeDependencies,sourceDependencyTool} from './source-dependencies.mjs';

const root=resolve(tmpdir(),'eagler-dependency-boundary/ports/th10');

test('title inventories include their actual common closure and the inventory tool',()=>{
  for(const path of ['web/cpp/game/GameInput.cpp','../../common/include/eagler/thprac/PracticeInput.hpp',
    '../../common/core/netplay/RollbackJournal.cpp','..named-header.hpp',sourceDependencyTool])
    assert.equal(isSourceDependency(root,path),true,path);
});

test('common access does not admit sibling titles, prefix lookalikes or parent escapes',()=>{
  for(const path of ['../th10-mp/tests/input.cpp','../../common-copy/header.hpp',
    '../../common/../private/header.hpp','../../../private/header.hpp',
    resolve(tmpdir(),'unrelated-source/header.hpp')])
    assert.equal(isSourceDependency(root,path),false,path);
  if(process.platform==='win32')assert.equal(isSourceDependency(root,'Z:/unrelated/header.hpp'),false);
});

test('WASI Clang Windows depfiles retain drive and directory separators', () => {
  const depfile = String.raw`source: D\:\workspace\eagler\tests\test.cpp \
  D\:\workspace\eagler\tests\..\web\cpp\game\Arithmetic.hpp`;
  const expected = [
    String.raw`D:\workspace\eagler\tests\test.cpp`,
    String.raw`D:\workspace\eagler\tests\..\web\cpp\game\Arithmetic.hpp`,
  ];
  assert.deepEqual(parseMakeDependencies(depfile), expected);
  assert.deepEqual(parseMakeDependencies(depfile.replaceAll(String.raw`D\:`, 'D:')), expected);
});

test('Make escapes for spaces, hash, dollar and backslash remain supported', () => {
  const depfile = String.raw`source: /src/space\ name.hpp /src/hash\#tag.hpp /src/money$$.hpp /src/back\\slash.hpp`;
  assert.deepEqual(parseMakeDependencies(depfile), [
    '/src/space name.hpp', '/src/hash#tag.hpp', '/src/money$.hpp', '/src/back\\slash.hpp',
  ]);
  assert.deepEqual(parseMakeDependencies('source:\r\n'), []);
  assert.throws(() => parseMakeDependencies('other: missing.hpp'), /target/);
});
