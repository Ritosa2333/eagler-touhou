// NATIVE_ROOM_STALL=1 tests RTC recovery and a deliberate exit via the waiting HUD.
// Set EAGLER_ROOM_SPECTATOR=1 to add a third process joining an active match.
// EAGLER_ROOM_EXIT_SEAT=0 asks the host to leave first. The default is the guest.
// node tests/runtime/callback-room.mjs /path/to/installed/bin/th07-mp /path/to/th07.dat
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {nativeRoom} from './native-coop-room.mjs';

const [entry, archive] = process.argv.slice(2).map(path => resolve(path));
const game = /^(th0[67])-mp$/.exec(basename(entry))?.[1];
if (!game || !archive) throw Error('Expected a th06-mp or th07-mp executable and game archive');
const work = mkdtempSync(join(tmpdir(), game + '-reject-'));
try {
    const probe = spawnSync(entry, ['--room-generation'], {cwd: work, encoding: 'utf8', timeout: 15000});
    assert.ifError(probe.error);
    assert.equal(probe.status, 0, probe.stderr);
    assert.doesNotMatch(probe.stderr, /\(null\) close arcfile/, 'The generation probe never opened an archive');
    const generation = probe.stdout.trim();
    const save = join(work, 'save');
    const launch = {code: '8034', run: 7, seat: 1, client: 'fixture-player-1',
        gameplay: 'ws://127.0.0.1:1/?room=' + game + 'mp-8034&run=7&player=1',
        room: {runtimeGeneration: generation, seats: [{loadout: 0}, {loadout: 1}]}};
    function reject(overrides, message) {
        const result = spawnSync(entry, ['--archive', archive, '--save', save, '--content', dirname(entry),
            '--no-music', '--launcher-room'], {cwd: work, encoding: 'utf8', timeout: 15000,
            input: JSON.stringify({...launch, ...overrides}) + '\n'});
        assert.ifError(result.error);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, message);
        assert.equal(existsSync(save), false, 'Rejected room touched game saves');
    }
    reject({room: {...launch.room, runtimeGeneration: 'stale'}}, /Room generation/);
    reject({seat: 2}, /Invalid cooperative room parameter/);
    reject({room: {...launch.room, difficulty: game === 'th07' ? 6 : 5}}, /Invalid cooperative room parameter/);
    reject({room: {...launch.room, seats: [{loadout: 0}, {loadout: game === 'th07' ? 6 : 4}]}}, /Invalid room loadout/);
} finally {
    rmSync(work, {recursive: true, force: true});
}

const stageFailures = [];
await nativeRoom({
    game, runtime: game + 'mp', exitSeat: Number(process.env.EAGLER_ROOM_EXIT_SEAT ?? 1),
    inputStall: process.env.NATIVE_ROOM_STALL === '1', stallRoute: 'rtc',
    setup: () => ({env: {EAGLER_CALLBACK_ROOM_TRACE: '1'}}),
    spectatorProgress: process.env.EAGLER_ROOM_SPECTATOR==='1' ? line => {
        const match = /^CALLBACK_ROOM_PLAYBACK (\d+)$/.exec(line);
        if (match) return Number(match[1]);
    } : undefined,
    progress(line) {
        if (line.startsWith('netplay lan stage: FAIL ')) stageFailures.push(line);
        const match = /^CALLBACK_ROOM_FRAME (\d+) (\d+)$/.exec(line);
        if (match && Number(match[2]) !== 0xffffffff)
            return Math.min(Number(match[1]), Number(match[2]));
    },
});
assert.deepEqual(stageFailures, [], 'A clean process exit must not hide a failed netplay stage');
