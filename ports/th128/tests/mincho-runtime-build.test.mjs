import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {launcherRuntimeInputs} from '../tools/package-launcher-runtime.mjs';

test('packaged TH128 runtimes pin the original Japanese text rasterizer sources', () => {
  const {inputs} = launcherRuntimeInputs();
  for (const file of ['tools/build-mincho-raster.mjs', 'tools/freetype-mincho.patch',
    'src/text/OriginalMincho.cpp', 'licenses/FreeType-FTL.txt']) {
    assert.ok(inputs[file], file);
    const bytes = readFileSync(new URL('../'+file, import.meta.url));
    assert.equal(inputs[file], createHash('sha256').update(bytes).digest('hex'), file);
  }
});
