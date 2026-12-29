import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

test('third midboss type10 uses the actual45 profile/ANM with all original color mappings',()=>{
 const report=readReport('boss-type10-fixtures.json');assert.equal(report.apiReturnsAssigned,false);
 const profile=Buffer.from(report.profile.hex,'hex');assert.equal(createHash('sha256').update(profile).digest('hex'),report.profile.sha256);

 const profileFile=temporary('boss-type10.bin');fs.writeFileSync(profileFile,profile);
 const output = compileWasm([path.join(import.meta.dirname, 'boss-type10.cpp'), 'src/game/BulletManager.cpp', 'src/game/BulletRules.cpp', 'src/game/BulletVisuals.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, ...ubsan, ...rawFiles]);
 const directory = assets();
 runWasm(output, [profileFile, path.join(directory,'raw/bullet.anm')]);
});
