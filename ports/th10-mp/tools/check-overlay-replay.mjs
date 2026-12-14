// Compare one rotation of the same confirmed replay. Timings are diagnostic
// only. Exact gameplay identity and the rendered panel are the pass criteria.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [reference, ...runs] = process.argv.slice(2);
assert(reference && runs.length === 3, 'Expected reference.csv and A, B, C output stems');

function frames(path) {
    const [header, ...rows] = readFileSync(path, 'utf8').trim().split(/\r?\n/);
    assert.equal(header, 'screen,frame,work_ms,active_gameplay,gameplay_hash');
    return rows.map((row, cursor) => {
        const [screen, frame, work, active, hash] = row.split(',');
        assert.equal(Number(frame), cursor, path);
        assert(Number.isFinite(Number(work)) && hash, path);
        return [screen, frame, active, hash].join(',');
    });
}

function pixels(path) {
    const file = readFileSync(path);
    assert.equal(file.toString('ascii', 0, 2), 'BM');
    assert.equal(file.readInt32LE(18), 960);
    assert.equal(file.readInt32LE(22), 540);
    assert.equal(file.readUInt16LE(28), 32);
    const image = file.subarray(file.readUInt32LE(10));
    assert.equal(image.length, 960 * 540 * 4);
    return image;
}

const expected = frames(reference);
assert(expected.length > 1500, 'Replay ended before input checks');
const original = pixels(runs[0] + '.bmp');
for (const [index, stem] of runs.entries()) {
    const mode = 'ABC'[index];
    const report = JSON.parse(readFileSync(stem + '.json', 'utf8'));
    assert.equal(report.mode[0], mode);
    assert.equal(report.controls && report.practiceToggle, true);
    assert.equal(report.chatCommitted, '等一下');
    assert.deepEqual(report.volume, [61, 61, 6, 2]);
    if (mode !== 'A') assert.equal(report.textOwnership, true);
    assert.equal(report.atlases.length, mode === 'C' ? 1 : 2);
    const actual = frames(stem + '.csv');
    assert.equal(actual.length, expected.length, stem);
    assert.equal(report.submissions.length, actual.length - 1, stem);
    actual.forEach((row, i) => {
        assert.equal(row, expected[i], stem + ' gameplay at ' + i);
        if (i) assert.equal(report.submissions[i - 1][0], i);
    });
    const image = pixels(stem + '.bmp');
    let maxDelta = 0;
    for (let i = 0; i < image.length; i++)
        maxDelta = Math.max(maxDelta, Math.abs(original[i] - image[i]));
    // Combined ImGui atlases can round the final colour by one 8-bit level.
    assert(maxDelta <= (mode === 'C' ? 1 : 0), stem + ' panel delta ' + maxDelta);
    console.log(report.mode, actual.length - 1, maxDelta, report.sdlTextEvents ? 'SDL' : 'UTF-8');
}
