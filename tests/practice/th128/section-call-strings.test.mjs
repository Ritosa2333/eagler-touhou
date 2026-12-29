import assert from 'node:assert/strict';
import test from 'node:test';
import { runNativeCpp } from '../../th128/native.mjs';

const src = new URL('../../../ports/th128/src/', import.meta.url);

test('all practice ECL call names are terminated ASCII with zero padding', () => {
  const result = runNativeCpp([new URL('./native/section-call-strings.cpp', import.meta.url)], {
    includes: [src],
  });
  assert.ok(Number(result) > 0);
});

test('practice overlays change VM jumps without altering the original ECL program', () => {
  runNativeCpp(
    [
      new URL('./native/branch-overlay.cpp', import.meta.url),
      new URL('ecl/EclProgram.cpp', src),
      new URL('ecl/EclVm.cpp', src),
    ],
    { includes: [src] },
  );
});
