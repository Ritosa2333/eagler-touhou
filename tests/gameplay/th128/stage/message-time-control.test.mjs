import {compileWasm, runWasm, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const fixture = readReport('msg22-control-fixtures.json');

test('MSG22 434a20 queue evidence and native fade request', () => {
  assert.equal(fixture.schema, 'th128-msg22-control-fixtures/1');
  assert.equal(fixture.executable.sha256,
    'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(fixture.strings.queueName, '');
  assert.match(fixture.strings.fadeLog, /Sound : Fade Out Stage %d/);
  assert.equal(fixture.strings.bgmFormat, '../../bgm/thbgm.fmt');
  assert.equal(fixture.strings.bgmData, 'thbgm.dat');
  assert.equal(fixture.constants.framesPerSecond, 60);
  assert.equal(fixture.constants.volumeDivisor, 100);
  assert.equal(fixture.queue.capacity, 31);
  assert.equal(fixture.queue.stride, 0x10c);
  assert.deepEqual(fixture.operationTable.targets,
    ['0x004586b5', '0x004586f9', '0x00458893', '0x00458835',
     '0x004588b5', '0x004588ef', '0x0045890d', '0x00458698']);
  const args = [2, 8, 4, 11, 2, 2, -2];
  for (const [index, item] of fixture.cases.entries()) {
    assert.equal(item.stop.reason, 'returned');
    assert.equal(item.queue.operation, 5);
    assert.equal(item.queue.name, '');
    assert.equal(item.queue.field8, 0);
    assert.equal(item.queue.arg, args[index]);
  }
  assert.equal(fixture.slices['0x434a20:0x434a70'].sha256.length, 64);
  assert.equal(fixture.slices['0x4588b5:0x4588ef'].sha256.length, 64);
  const output = compileWasm([path.join(import.meta.dirname, 'message-time-control.cpp'), 'src/game/MessageTimeControl.cpp'], [...warnings, '-fexceptions']);

  const input = [
    'PLAN 1 1', 'PLAN 3 1', 'PLAN 5 1', 'PLAN 8 1', 'PLAN 10 1', 'PLAN 13 1',
    'PLAN 15 1', 'PLAN 16 1', 'PLAN 0 1', 'PLAN 2 0.5', 'PLAN 3 0.5', 'PLAN 2 0.7',
    'PLAN 2 0', 'PLAN 2 2', 'PLAN 2 -1', 'PLAN 24 1', 'PLAN -1 1',
    'PLAN 1 nan', 'PLAN 1 inf', 'PLAN 1 1e-9', 'PLAN 1 1e-7', 'PLAN 1 -1e-7',
    'STEP 480 480', 'STEP 1 480', 'STEP 2 480', 'STEP 2 2', 'STEP 1 2',
    'STEP 10 0', 'STEP 481 480',
  ];
  const expectedLines = [
    'fade op=5 base=8 scaled=8 frames=480 seconds=8 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=2 frames=120 seconds=2 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=8 frames=480 seconds=8 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=8 frames=480 seconds=8 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=16 frames=960 seconds=16 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=2 scaled=4 frames=240 seconds=4 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=11 frames=660 seconds=11 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=8 frames=480 seconds=8 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=8 frames=480 seconds=8 start=0 end=-5000 mode=1 immediate=0',
    'fade op=5 base=8 scaled=-8 frames=-480 seconds=-8 start=0 end=-5000 mode=1 immediate=1',
    'unsupported invalid-stage',
    'unsupported invalid-stage',
    'unsupported invalid-clock',
    'unsupported invalid-clock',
    'unsupported conversion-overflow',
    'unsupported duration-overflow',
    'unsupported duration-overflow',
    'step active=1 remaining=479 volume=-11',
    'step active=0 remaining=0 volume=-5000',
    'step active=1 remaining=1 volume=-4990',
    'step active=1 remaining=1 volume=-2500',
    'step active=0 remaining=0 volume=-5000',
    'step active=0 remaining=0 volume=-5000',
    'step active=1 remaining=480 volume=0',
  ];
  const run = runWasm(output, [], input.join('\n') + '\n');

  assert.deepEqual(run.trim().split(/\r?\n/), expectedLines);
});
