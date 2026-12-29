// node tests/runtime/native-frame-times.mjs /path/to/bin/th11 /path/to/bin/th15-mp ...
// Only synthetic files in a temporary directory are ever offered as frame-time outputs.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';

const entries = process.argv.slice(2);
assert(entries.length, 'Pass at least one TH11, TH15 or TH17 desktop executable');

for (const entry of entries.map(path => resolve(path))) {
    const name = basename(entry, '.exe');
    assert.match(name, /^th1[157](-mp)?$/);
    const [game, multiplayer] = name.split('-');
    const cwd = mkdtempSync(join(tmpdir(), name + '-timings-'));
    const env = {...process.env, HOME:cwd, XDG_DATA_HOME:cwd, XDG_CONFIG_HOME:cwd, APPDATA:cwd,
        SDL_VIDEO_DRIVER:'fixture-disabled', SDL_VIDEODRIVER:'fixture-disabled', SDL_AUDIO_DRIVER:'dummy'};
    const replay = ['--replay', 'record.rpy'];
    const output = join(cwd, 'frames.csv');
    const rejected = /Frame-time output refers to an input file/;
    let checks = 0;

    function run(args) {
        const result = spawnSync(entry, ['--content', 'assets', '--save', 'save', ...args, '--frame-times', 'frames.csv'],
            {cwd, env, encoding:'utf8', timeout:30000});
        assert.ifError(result.error);
        return result;
    }
    function protect(input, args = replay) {
        const original = join(cwd, input);
        writeFileSync(original, 'preserve ' + input);
        linkSync(original, output);
        const {status, stderr} = run(args);
        assert.equal(status, 2, name + ' accepted a hard link to ' + input + ': ' + stderr);
        assert.match(stderr, rejected, name + ' rejected the wrong option for ' + input + ': ' + stderr);
        assert.equal(readFileSync(original, 'utf8'), 'preserve ' + input);
        unlinkSync(output);
        ++checks;
    }
    try {
        mkdirSync(join(cwd, 'assets/fonts'), {recursive:true});
        protect('record.rpy');
        if (multiplayer) protect('room.json', ['--room', 'room.json']);
        protect('assets/' + game + '.dat');
        protect('assets/fonts/codepages.bin');
        protect('assets/fonts/cp932.bin');
        protect('assets/unifont.otf');
        const options = ['archive', 'touch-config'];
        if (game === 'th11') {
            protect('assets/msgothic.ttc');
            protect('assets/fonts/msgothic.ttc');
        } else {
            protect('assets/' + game + '.data');
            protect('assets/fonts/msgothic.ttc', [...replay, '--font', 'missing.ttc']);
            options.push('font', 'font-map', 'unifont');
        }
        for (const flag of options) protect(flag + '.bin', [...replay, '--' + flag, flag + '.bin']);
        // A distinct output must pass the argument checks and reach startup.
        const {status, stderr} = run(replay);
        assert.equal(status, 1, stderr);
        assert.doesNotMatch(stderr, rejected);
        console.log(name + ' rejected ' + checks + ' input aliases and accepted a distinct output');
    } finally {
        rmSync(cwd, {recursive:true, force:true});
    }
}
