import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('section calls use ASCII ECL identifiers and fit the original instruction buffers', () => {
  const source = readFileSync(new URL('../../../../common/third_party/thprac/thprac/src/thprac/thprac_th128.cpp', import.meta.url), 'utf8');
  const calls = [...source.matchAll(/<<\s*0x([a-f0-9]+)\s*<<\s*"([^"]+)"\s*<<\s*\(char\)\'\\0\'/gi)];
  assert.ok(calls.length > 0);
  for (const [,width,name] of calls) {
    assert.match(name, /^[A-Za-z0-9_]+$/);
    assert.equal(Buffer.byteLength(name, 'ascii') + 2, parseInt(width, 16));
  }
});
