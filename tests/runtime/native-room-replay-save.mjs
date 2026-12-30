// node tests/runtime/native-room-replay-save.mjs /path/to/prepared/bin/th15-mp /path/to/th15.dat
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';

assert.equal(process.platform, 'linux');
assert.equal(process.argv.length, 4, 'Expected the prepared multiplayer program and its game archive');
const [entry, archive] = process.argv.slice(2).map(path => resolve(path));
assert.match(basename(entry), /^th(15|17)-mp$/);
const game = basename(entry).slice(0, 4);
const root = mkdtempSync(join(tmpdir(), game + '-mp-replay-'));

async function launch(save, replay) {
    const flags = ['--archive', archive, '--content', dirname(entry), '--save', save,
        '--no-music', '--no-vsync', '--render-scale', '1', '--frame-times', join(root, 'frames.csv')];
    if (replay) flags.push('--replay', replay);
    const child = spawn(entry, flags, {
        cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
        env: {
            PATH: process.env.PATH, HOME: root, XDG_RUNTIME_DIR: root,
            SDL_VIDEODRIVER: 'offscreen', SDL_AUDIODRIVER: 'dummy', LP_NUM_THREADS: '1',
            TH17_TEST_ROOM_TRACE: '1', EAGLER_BGM_VOLUME: replay ? '12' : '49',
            EAGLER_SFX_VOLUME: replay ? '89' : '31', EAGLER_VOLUME_GLOBAL: '1',
        },
    });
    let log = '';
    const ready = game.toUpperCase() + '_TITLE_READY';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
        log += chunk;
        if (!replay && !child.killed && log.includes(ready)) child.kill('SIGTERM');
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 45000);
    try {
        const [code] = await once(child, 'close');
        assert.equal(code, replay ? 1 : 0, log);
        assert.ok(log.includes(ready), log);
        if (replay) assert.match(log, /Room or replay rejected/);
    } finally {
        clearTimeout(timer);
    }
}

function snapshot(directory) {
    const files = new Map();
    for (const path of readdirSync(directory, {recursive: true})) {
        const file = join(directory, path);
        const info = statSync(file, {bigint: true});
        if (info.isFile()) files.set(path, {bytes: readFileSync(file), modified: info.mtimeNs});
    }
    return files;
}

try {
    // A normal launch must still save. Use those files for the existing profile.
    const profile = join(root, 'profile');
    await launch(profile);
    assert.ok(readFileSync(join(profile, 'score' + game + '.dat')).length);
    assert.deepEqual([...readFileSync(join(profile, game + '.cfg')).subarray(0x22, 0x24)], [49, 31]);
    const failures = [];
    for (const state of ['new', 'existing']) {
        for (const kind of ['missing', 'empty', 'invalid']) {
            const save = join(root, state + '-' + kind);
            if (state === 'existing') cpSync(profile, save, {recursive: true});
            mkdirSync(join(save, 'replay'), {recursive: true});
            const replay = join(save, 'replay', game.toUpperCase() + 'MP_05.RPYX');
            if (kind !== 'missing') writeFileSync(replay, kind === 'empty' ? '' : 'invalid recording');
            const before = snapshot(save);
            await launch(save, replay);
            const after = snapshot(save);
            const changed = [...new Set([...before.keys(), ...after.keys()])].filter(path =>
                !before.has(path) || !after.has(path) || before.get(path).modified !== after.get(path).modified ||
                !before.get(path).bytes.equals(after.get(path).bytes));
            if (changed.length) failures.push({state, kind, changed});
        }
    }
    assert.deepEqual(failures, [], 'Rejected replay changed player files');
    console.log(game, 'normal save and 6 rejected replay checks passed');
} finally {
    rmSync(root, {recursive: true, force: true});
}
