import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings, bulletSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real typed4 profile/ANM39 joins radial pool birth, half-speed startup and full ETEX1 update',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'typed4-host.cpp'), ...bulletSources], [...warnings, ...ubsan, ...rawFiles]);

 const directory = assets();
 const profile=JSON.parse(fs.readFileSync(path.join(directory,'animations/bullet-native-profiles.json'))).profiles[0],file=temporary('profile4.bin');fs.writeFileSync(file,Buffer.from(profile.hex,'hex'));
 const run = runWasm(output, [file, path.join(directory,'raw/bullet.anm')]);assert.match(run,/actual type4/);
});
