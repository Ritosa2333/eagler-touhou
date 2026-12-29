import {compileWasm, rawFiles, root, runWasm, ubsan, warnings, stageSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real StageWorld/Manager 529 selector2 live owner callback', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'enemy-bullet-callback-live.cpp'), ...stageSources], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const profile = path.join(root, 'local/runtime/bullet-profile-8.bin');
    assert.ok(fs.existsSync(profile));
    const run = runWasm(output, [profile]);
    assert.match(run, /PASS real StageWorld\/Manager selector2 live owner/);
});
