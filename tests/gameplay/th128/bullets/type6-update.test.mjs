import {assets, compileWasm, rawFiles, root, runWasm, temporary, ubsan, warnings, bulletSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real Manager/BulletUpdateHost type6 first update after extension2 birth', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'type6-update.cpp'), ...bulletSources], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const profile = JSON.parse(fs.readFileSync(path.join(assets(),'animations/bullet-type6-profile.json'), 'utf8'));
    const profileFile = temporary('type6-profile.bin');
    fs.writeFileSync(profileFile, Buffer.from(profile.hex, 'hex'));
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const animation = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw/bullet.anm');
    const run = runWasm(output, [profileFile, animation]);
    assert.match(run, /PASS real Manager\/BulletUpdateHost type6 first update/);
});
