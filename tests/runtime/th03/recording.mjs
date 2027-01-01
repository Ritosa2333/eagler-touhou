import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeReplay, decodeReplay} from '../../../ports/th03/web/native-replay.mjs';
import {createConfirmedDriver} from '../../../ports/th03/web/native-confirmed-driver.mjs';
import {packTouch, unpackTouch} from '../../../ports/th03/web/touch-input.js';

const [checker, host, mode] = process.argv.slice(2);
const motion = packTouch(0, {active:true, begin:true, x:-8192, y:8191});
const other = packTouch(64, {active:true, begin:true, unlimited:true, x:9, y:-14});
const solo = {
    mode:'solo', focus:true, native:[5], files:{'YUME.CFG':[0,1,255], 'YUME.NEM':[3,2], 'PODD.CFG':[]},
    rows:[[32,32,0,motion,1], [16,16,1,0,0], [1,1,0,0,1]],
};
const match = {
    difficulty:2, seed:34, focus:true, restartVote:true, native:[1,2,3],
    match:{version:1, game:'th03', start:1, frames:8, winner:1, characters:[1,2]},
    rows:[[512,64], [32,other], [128,0], [0,0], [2048+3,0], [128,0],
        [motion,other,[512,2,-1,4],[0,0,1024,5]], [0,0], [1,2]],
};
const encode = ({rows, focus, native, ...extra}) => encodeReplay(rows, focus, native, extra);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const legacy = tape => {
    const body = Buffer.from(JSON.stringify(tape));
    return Buffer.from(JSON.stringify({sha:digest(body), body:[...body]}));
};

// Compare the exact native controls emitted by the web driver's immutable
// input prefix, including the paused frames which must skip simulation.
const touch = ({active, unlimited, x, y}) => [+active, +unlimited, x, y];
function expectedMatch(tape) {
    const motion = [], charges = [];
    let buttons, focused;
    const driver = createConfirmedDriver({
        _th03_classic_scene:() => 9, _th03_classic_surrender_allowed:() => true,
        _th03_classic_touch(seat, active, begin, unlimited, x, y) {
            motion[seat] = touch({active, unlimited, x, y});
        },
        _th03_classic_assist_pair(...values) { focused = values.map(Number); },
        _th03_classic_charge_enable() { charges.length = 0; },
        _th03_classic_charge_set(seat, mode, ...values) { charges[seat] = values; },
        _th03_classic_step_pair(...values) { buttons = values; return 0; },
    }, tape);
    return tape.rows.map(([a,b,...levels]) => driver.step([a,b], levels.length ? levels : undefined)
        ? [...buttons, ...focused, ...motion.flat(), ...charges.flat()].join(' ') : 'pause');
}
const expectedSolo = tape => tape.rows.map(([bits,system,charge,packed,focus]) =>
    [bits,0,system,charge,focus,0, ...touch(unpackTouch(packed)), 0,0,0,0].join(' '));

const root = mkdtempSync(join(tmpdir(), 'th03-replay-'));
const tmp = join(root, 'tmp');
const env = {...process.env, TMP:tmp, TEMP:tmp, TMPDIR:tmp, HOME:root, USERPROFILE:root, APPDATA:root,
    LOCALAPPDATA:root, XDG_DATA_HOME:root, SDL_VIDEO_DRIVER:'dummy', SDL_AUDIO_DRIVER:'dummy'};
const run = (entry, bytes, args, code, label) => {
    writeFileSync(join(root, 'test.th03r'), bytes);
    const result = spawnSync(entry, args, {cwd:root, env, encoding:'utf8', windowsHide:true, timeout:30000});
    assert.ifError(result.error);
    assert.equal(result.status, code, label + ': ' + result.stderr);
    assert.deepEqual(readdirSync(tmp), [], 'Private replay workspace was not removed');
    return result;
};
const check = (bytes, kind, code, label) => run(checker, bytes, ['test.th03r', kind], code, label);

try {
    mkdirSync(tmp);
    for (const [kind, input] of Object.entries({solo, match})) {
        const bytes = await encode(input);
        const parsed = await decodeReplay(bytes);
        const current = check(bytes, kind, 0, kind);
        const previous = check(legacy(parsed), kind, 0, 'legacy ' + kind);
        const lines = current.stdout.trim().split(/\r?\n/);
        const saved = lines.filter(row => row.startsWith('file ')).sort();
        assert.deepEqual(saved, Object.entries(input.files ?? {}).map(([file, data]) =>
            ['file', file, digest(Buffer.from(data))].join(' ')).sort());
        assert.match(lines.at(-1), /^snapshot [a-f0-9]{64}$/);
        assert.equal(previous.stdout.trim().split(/\r?\n/).at(-1), lines.at(-1));
        assert.deepEqual(lines.slice(saved.length, -1), kind === 'solo' ? expectedSolo(parsed) : expectedMatch(parsed));
        check(bytes, kind === 'solo' ? 'match' : 'solo', 1, 'wrong mode');
    }
    const minimalMatch = {schema:'eagler-th03-native/1', rows:[[0,512],[32,0]], native:[1,2,3], focus:true};
    check(legacy(minimalMatch), 'match', 0, 'legacy match defaults');
    check(legacy({...minimalMatch, schema:'unknown'}), 'match', 1, 'bad schema');
    // Re-sign malformed payloads so these tests reach the per-title checks.
    for (const [kind, input, changes] of [
        ['solo',solo,[
            {rows:[[64,0,0,0,0]]}, {rows:[[0,65536,0,0,1]]}, {rows:[[0,0,2,0,0]]},
            {rows:[[0,0,0,2**45,1]]}, {rows:[[0,0,0,0,-1]]}, {rows:[]},
            {files:{'../YUME.CFG':[1]}}, {files:{'YUME.NEM':[256]}}, {files:[]},
            {native:[]}, {native:[1.25]}, {focus:1}, {mode:'versus'},
        ]],
        ['match',match,[
            {seed:2**32}, {difficulty:4}, {rows:[[1,-1]]}, {rows:[[1,2,3]]},
            {rows:[[1,2,[4096,0,-1,4],[0,0,-1,0]]]}, {rows:[[1,2,[0,0,-1,5],[0,0,-1,0]]]},
        ]],
    ]) {
        for (const change of changes) check(await encode({...input, ...change}), kind, 1, JSON.stringify(change));
    }
    const valid = await encode(mode === 'solo' ? solo : match);
    const damaged = valid.slice();
    damaged[9] ^= 1;
    check(damaged, mode, 1, 'bad digest');
    check(valid.subarray(0,40), mode, 1, 'truncated header');
    const old = legacy(await decodeReplay(valid));
    old[8] = old[8] === 48 ? 49 : 48;
    check(old, mode, 1, 'bad legacy digest');

    // The game host must reach content loading with a valid replay, and
    // reject a corrupt replay before asking for absent game data or saves.
    writeFileSync(join(root, 'FONT.ROM'), 'empty test fixture');
    mkdirSync(join(root, 'existing'));
    const sentinel = join(root, 'existing', 'YUME.NEM');
    writeFileSync(sentinel, 'untouched');
    const launch = (bytes, save, extra = [], code = 1) => run(host, bytes,
        ['--content', '.', '--save', save, '--replay', 'test.th03r', ...extra], code, 'host');
    assert.match(launch(valid, 'existing').stderr, /Cannot open TH03 content/);
    assert.match(launch(damaged, 'missing').stderr, /TH03 replay digest mismatch/);
    launch(valid, 'missing', ['--launcher-room'], 2);
    launch(valid, 'missing', ['--replay','test.th03r'], 2);
    assert.deepEqual(readdirSync(join(root, 'existing')), ['YUME.NEM']);
    assert.equal(readFileSync(sentinel, 'utf8'), 'untouched');
    assert(!existsSync(join(root, 'missing')));
} finally {
    rmSync(root, {recursive:true, force:true});
}
