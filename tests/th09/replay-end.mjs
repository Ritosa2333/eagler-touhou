import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [program, ...emulator] = process.argv.slice(2);
const directory = mkdtempSync('replay-end-');
try {
    const path = join(directory, 'events');
    // A win takes two rounds. The native match upload ends on the deciding
    // hit, while a full recording continues to the results screen.
    function check(events, success, ticks = events.length) {
        writeFileSync(path, events);
        const [command, ...args] = [...emulator, program, '--replay', path, '--uncapped', '--frame-times'];
        const result = spawnSync(command, args, {encoding: 'utf8', timeout: 5000});
        if (result.error) throw result.error;
        assert.equal(result.status, success ? 0 : 1, events + ' ' + result.stderr);
        assert.match(result.stderr, new RegExp(`TH09_REPLAY_END ticks=${ticks} frames=${events.length} .*complete=${+success}`));
        assert.equal(result.stdout.trim().split('\n').length, ticks + 1);
        if (success) assert.match(result.stderr, new RegExp(` cursor=${ticks} `));
    }
    check('w.w', true);
    check('w.', false);
    check('w.w.', false);
    check('w.w.f', true);
    check('w.w.f.', false, 5);
    check('w.s', false); // Winner, but the last input was not consumed.
    check('w.e', false); // Last presentation failed.
} finally {
    rmSync(directory, {recursive: true, force: true});
}
