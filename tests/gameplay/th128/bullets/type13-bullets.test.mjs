import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings, bulletSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('type13 original profile, remap, birth, ANM, freeze and typed tick', () => {
    const fixture = readReport('type13-bullet-fixtures.json');
    assert.equal(fixture.schema, 'th128-original-type13-bullet/1');
    assert.equal(fixture.profile.script, 48);
    assert.equal(fixture.profile.secondaryScript, 0);
    assert.equal(fixture.profile.hitboxSize, 2.4000000953674316);
    assert.equal(fixture.profile.auxiliarySize, 16);
    assert.equal(fixture.profile.appearance, 4);
    assert.equal(fixture.profile.selector, 6);
    assert.equal(fixture.profile.freezePolicy, 0);
    assert.deepEqual(fixture.profile.spriteRemapColor6, [246, 326, 342, 349]);
    assert.equal(fixture.profile.cancellationScriptColor6, 349);
    assert.equal(fixture.profile.sha256, createHash('sha256').update(Buffer.from(fixture.profile.hex, 'hex')).digest('hex'));
    const output = compileWasm([path.join(import.meta.dirname, 'type13-bullets.cpp'), ...bulletSources, 'src/game/IceContact.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const profilePath = temporary('type13-profile.bin');
    fs.writeFileSync(profilePath, Buffer.from(fixture.profile.hex, 'hex'));
    const animation = path.join(assets(),'raw/bullet.anm');
    assert.equal(createHash('sha256').update(fs.readFileSync(animation)).digest('hex'),
        '9860822687f33e740f2a5e1fb25a4b05cf27b0fc6d15ed9626fb903986f7784c');
    const run = runWasm(output, [profilePath, animation]);
    assert.match(run, /PASS type13 profile, birth, remap, single ANM, freeze and tick/);
});
