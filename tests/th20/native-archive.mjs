// node tests/th20/native-archive.mjs /path/to/bin/th20 /path/to/th20.data [/path/to/th19.dat]
// Use a disposable save and a deliberately absent video driver. An intact
// archive must reach SDL. Every other case must fail earlier without saving.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
    truncateSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';

const [entry, archive, other] = process.argv.slice(2).map(name => resolve(name));
assert(entry && archive, 'Pass the installed TH20 executable and a valid local TH20 archive');
const cwd = mkdtempSync(join(tmpdir(), 'th20-archive-'));
const save = join(cwd, '原有存档');
const previous = new Map([
    ['th20.cfg', Buffer.from([0x50, 0x31, 0, 0xff, 0x4b])],
    ['scoreth20.dat', Buffer.from('unchanged')],
    ['scoreth20bak.dat', Buffer.from('original backup')],
]);
function run(file, expected) {
    const child = spawnSync(entry, ['--content', dirname(entry), '--save', save, '--archive', file, '--no-music'], {
        cwd, windowsHide:true, encoding:'utf8', timeout:30000,
        env: {...process.env, SDL_VIDEO_DRIVER:'eagler-unavailable', SDL_AUDIO_DRIVER:'dummy'},
    });
    if (child.error) throw child.error;
    assert.equal(child.signal, null);
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, expected);
    assert.deepEqual(readdirSync(save).sort(), [...previous.keys()].sort());
    for (const [name, bytes] of previous) assert.deepEqual(readFileSync(join(save, name)), bytes);
}
try {
    mkdirSync(save);
    for (const [name, bytes] of previous) writeFileSync(join(save, name), bytes);
    const invalid = join(cwd, 'th20.dat');
    run(invalid, /Invalid TH20 archive/);
    writeFileSync(invalid, 'short');
    run(invalid, /Invalid TH20 archive/);
    truncateSync(invalid, statSync(archive).size);
    run(invalid, /Invalid TH20 archive/);
    if (other) run(other, /Invalid TH20 archive/);
    run(archive, /eagler-unavailable/);
    console.log('TH20 rejected invalid data before SDL and preserved the previous save');
} finally {
    rmSync(cwd, {recursive:true, force:true});
}
