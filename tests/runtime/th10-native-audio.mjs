// Linux SDL3 with ALSA, dummy audio and offscreen video.
// node tests/runtime/th10-native-audio.mjs /path/to/prepared/bin/th10[-mp] /path/to/th10.data
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';

assert.equal(process.platform, 'linux');
assert.equal(process.argv.length, 4, 'Expected a prepared TH10 entry and the game archive');
const [entry, archive] = process.argv.slice(2).map(path => resolve(path));
const game = basename(entry);
assert.match(game, /^th10(-mp)?$/);
const root = mkdtempSync(join(tmpdir(), game + '-audio-'));

async function launch(driver, replay = false) {
    const name = driver + (replay ? '-replay' : '');
    const frames = join(root, name + '.csv');
    const flags = ['--archive', archive, '--content', dirname(entry), '--save', join(root, name),
        '--no-music', '--no-vsync', '--limit-presentation-to-60', '--save-language', 'jp', '--frame-times', frames];
    if (replay) flags.push('--replay', join(root, 'sample.rpy'));
    const child = spawn(entry, flags, {
        cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
        env: {
            PATH: process.env.PATH, HOME: root, XDG_RUNTIME_DIR: root, LANG: 'C',
            SDL_VIDEODRIVER: 'offscreen', LP_NUM_THREADS: '1',
            SDL_AUDIODRIVER: driver, ALSA_CONFIG_PATH: join(root, 'empty.conf'),
        },
    });
    let log = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log += chunk; });
    const close = driver === 'dummy' ? setTimeout(() => child.kill('SIGTERM'), 8000) : null;
    const limit = setTimeout(() => child.kill('SIGKILL'), 45000);
    try {
        const [code] = await once(child, 'close');
        const detail = game + ' ' + name + '\n' + log;
        if (driver === 'dummy') {
            assert.equal(code, 0, detail);
            assert.doesNotMatch(log, /Cannot open audio device|Cannot install audio callback/, detail);
            assert.ok(readFileSync(frames, 'utf8').trim().split('\n').length > 10, detail);
        } else {
            assert.equal(code, 1, detail);
            // ALSA also logs its own "Unknown PCM default". Require SDL's reason from the program.
            assert.match(log, driver === 'alsa'
                ? /Cannot open audio device: ALSA: .+/
                : /Cannot open audio device: .*unavailable/, detail);
            if (game === 'th10-mp' && !replay) assert.match(log, /th10 runtime error -3: Cannot open audio device/, detail);
        }
        console.log(game, name, 'passed');
    } finally {
        clearTimeout(close);
        clearTimeout(limit);
    }
}

try {
    writeFileSync(join(root, 'empty.conf'), '');
    // Audio opens while preparing the title, before the replay is read.
    writeFileSync(join(root, 'sample.rpy'), 'not a recording');
    await launch('unavailable');
    await launch('alsa');
    await launch('unavailable', true);
    await launch('dummy');
} finally {
    rmSync(root, {recursive: true, force: true});
}
