import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [probe, host, multiplayer] = process.argv.slice(2);
const root = mkdtempSync(join(tmpdir(), 'th02-replay-'));
const scratch = join(root, 'tmp');
const env = {...process.env, HOME:root, USERPROFILE:root, APPDATA:root, LOCALAPPDATA:root,
    TMP:scratch, TEMP:scratch, TMPDIR:scratch, XDG_DATA_HOME:root, SDL_VIDEO_DRIVER:'dummy', SDL_AUDIO_DRIVER:'dummy'};
function run(program, args, code) {
    const result = spawnSync(program, args, {cwd:root, env, encoding:'utf8', windowsHide:true, timeout:30000});
    assert.ifError(result.error);
    assert.equal(result.status, code, result.stderr);
    assert.deepEqual(readdirSync(scratch), []);
    return result;
}

try {
    mkdirSync(scratch);
    mkdirSync(join(root, 'saved', 'rep'), {recursive:true});
    const sentinel = join(root, 'saved', 'rep', 'slot-00.rep');
    writeFileSync(sentinel, 'untouched');
    // A truncated DATA package lets both modes exercise content loading without retail assets.
    writeFileSync(join(root, 'th02.data'), 'empty');
    const file = '外部 录像.rep';
    const generated = run(probe, ['--synthetic', 'stage.rep'], 0);
    assert.equal(JSON.parse(generated.stdout).length, 121);
    const bytes = readFileSync(join(root, 'stage.rep'));
    assert.equal(bytes.subarray(0, 8).toString(), 'SOEWRPLY');
    writeFileSync(join(root, file), bytes);
    const launch = (save, args, code) =>
        run(host, ['--content', '.', '--save', save, ...args], code).stderr;
    assert.match(launch('ordinary', [], 1), /Invalid PC-98 package length/);
    assert(existsSync(join(root, 'ordinary')));
    const replay = ['--replay', file];
    launch('missing', ['--replay', ''], 2);
    launch('missing', [...replay, '--launcher-room'], 2);
    launch('missing', [...replay, ...replay], 2);
    if (multiplayer === '1') {
        launch('missing', replay, 2);
    } else {
        assert.match(launch('saved', replay, 1), /Invalid PC-98 package length/);
        assert.match(launch('missing', replay, 1), /Invalid PC-98 package length/);
        assert.match(launch('missing', ['--replay', 'saved'], 1), /Missing TH02 replay/);
        for (const [offset, reason] of [[0, /Not a native SoEW replay/], [8, /Unsupported native replay version/],
            [28, /Invalid native replay size or checksum/]]) {
            const damaged = Buffer.from(bytes);
            damaged[offset] ^= 0x80;
            writeFileSync(join(root, file), damaged);
            assert.match(launch('missing', replay, 1), reason);
        }
    }
    assert.deepEqual(readdirSync(join(root, 'saved')), ['rep']);
    assert.equal(readFileSync(sentinel, 'utf8'), 'untouched');
    assert(!existsSync(join(root, 'missing')));
} finally {
    rmSync(root, {recursive:true, force:true});
}
