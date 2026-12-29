import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {assets} from '../../gameplay/th128/wasm.mjs';
import {openProfile, type6} from './bullet-profiles.mjs';

for (const variant of ['ja', 'zh']) {
  test(variant + ' delivers the original type6 profile through the World loader', async () => {
    const profile = JSON.parse(readFileSync(join(assets(variant), 'animations/bullet-type6-profile.json')));
    assert.deepEqual(profile, type6);
    const run = await openProfile(profile);
    await run.finished;
    assert.deepEqual(run.uploads.map(upload => upload.bytes), [type6.hex]);
  });
}
