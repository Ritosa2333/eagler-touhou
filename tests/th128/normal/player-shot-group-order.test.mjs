import assert from 'node:assert/strict';
import test from 'node:test';
import * as draw from '../../../ports/th128/site/runtime/draw.mjs';

test('playerShotGroup follows the original ANM layer12 native priority and keeps known passes', () => {
    const groupPriority = draw.nativeDrawPriority(12);
    assert.equal(groupPriority, 26);
    assert.notEqual(groupPriority, 25);
    assert.notEqual(groupPriority, 32);
    assert.equal(draw.nativeRecordPriority({layer: 12, drawPass: 'playerShotGroup'}), groupPriority);
    assert.equal(draw.nativeRecordPriority({layer: 12, drawPass: 'hostile-bullets'}), 32);
    assert.equal(draw.nativeRecordPriority({layer: 12, drawPass: 'player'}), 25);
    assert.equal(draw.nativeRecordPriority({layer: 12, drawPass: 'frozen-bullets'}), 24);
    const records = [
        {id: 1, layer: 12, drawPass: 'hostile-bullets'},
        {id: 2, layer: 12, drawPass: 'playerShotGroup'},
        {id: 3, layer: 12, drawPass: 'player'},
        {id: 4, layer: 12, drawPass: 'frozen-bullets'},
    ];
    assert.deepEqual(draw.orderDrawLayers(records, {world: true}).map(record => record.id), [4, 3, 2, 1]);
    assert.throws(() => draw.nativeRecordPriority({layer: 12, drawPass: 'playerShotGroupUnknown'}));
    assert.throws(() => draw.nativeRecordPriority({layer: 27, drawPass: 'playerShotGroup'}));
});
