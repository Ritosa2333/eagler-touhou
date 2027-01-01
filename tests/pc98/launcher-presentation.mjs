import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const token = randomUUID();
const receipt = 'EAGLER_PRESENT ' + token;
function run(mode, id = token) {
    const env = {...process.env, SDL_VIDEO_DRIVER:'dummy', SDL_AUDIO_DRIVER:'dummy', EAGLER_PRESENT_RUN:id};
    const result = spawnSync(process.argv[2], [mode], {env, encoding:'utf8', timeout:10000, windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trimEnd().split(/\r?\n/);
}

// The live frame, device reset and next frame share one receipt.
assert.deepEqual(run('play'), [receipt + ' open', 'drawing', receipt + ' first']);
assert.deepEqual(run('cancel'), [receipt + ' open']);
assert.deepEqual(run('replay'), ['drawing']);
assert.deepEqual(run('play', ''), ['drawing']);
