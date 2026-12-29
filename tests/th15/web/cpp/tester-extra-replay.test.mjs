import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {report, sha, wasm} from './helpers.mjs';
import {readProcessCapture,compareProcessStage} from './process-capture.mjs';

test('Supplied Sanae Extra replay matches original stocks, drops, deaths and all boss phases', async () => {
  const capture = readProcessCapture({
    replay: 'reference/replays/tester-extra-sanae.rpy',
    trace: 'reference/native/tester-extra-sanae-frames.bin',
    words: 20,
    replayHash: 'a0a6a00e3ed8a42eecc6de8722358ccb2633570cf942ae18a646e5fdde2d0d5c',
    traceHash: 'a8b1be7e174f52f524ff0c058d71c851fbac5e1d0d25ab599d1548c0bf14082c',
  });
  assert.deepEqual([...capture.stages.keys()], [7]);
  const milestones = [];
  const {checks} = await compareProcessStage(capture, {stage:7, character:2}, {
    requireEveryFrame:true,
    onFrame({frame, native, actual, pieces}) {
      if (frame === 10405 || (native[6] === 3014003 && !milestones.some(s => s.displayedScore === 30140030))) {
        milestones.push({frame,displayedScore:native[6]*10,lives:actual[7],bombs:actual[9],pieces});
      }
    },
  });
  assert.equal(checks,40860);
  report('tester-extra-replay', {
    passed:true, ...capture.hashes, checks, milestones, firstPreviouslyFailingFrame:10405, coreWasmSha256:sha(readFileSync(wasm)),
    scope:'Actual supplied th15_01.rpy, Sanae/Extra/Legacy, with natural life and no invulnerability. Atomic original-process captures retain original update/draw callbacks; only window presentation/wait outputs are suppressed. Every active frame through the input stream compares 14 gameplay fields plus life pieces, Bomb pieces and extend tier. Includes the screenshot score and post-midboss reward. Terminal input marker and browser presentation are separate checks.',
  });
});
