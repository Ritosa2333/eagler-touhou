import test from 'node:test';
import {report} from './helpers.mjs';
import {readProcessCapture,compareSixStages} from './process-capture.mjs';

test('TH15 supplied Legacy replay preserves original executable gameplay state through all six stages', async () => {
  const capture = readProcessCapture({
    replay: 'reference/replays/th15_ud0186.rpy',
    trace: 'artifacts/native-process-replay/native-replay-frames.bin',
    words: 16,
    replayHash: '480e93f57235a8f4ceef9e1a3182d6e98bf4307c1390e7d872829d00d5886c76',
    traceHash: 'f1a6b014632a699fd016111612915e88781e975029ed54844103423c2d4d396c',
  });
  const run = await compareSixStages(capture, {minimumChecks:17000, reportBulletCounts:true});
  report('external-replay-original-process-state', {
    passed:true, ...capture.hashes, ...run,
    scope:'Atomic end-of-frame captures from an isolated real original 1.00b process with update/draw callbacks retained. Only presentation waits and device Present were bypassed for diagnostic speed. Comparison covers replay input, exact player position/state, score, deaths, life/Bomb stock, power, gameplay RNG seed/call count and enemy count. Per-frame visible bullet counts are reported separately; initial/transition loading and out-of-stream stage labels are excluded. Browser lifecycle and live rendering are validated separately.',
  });
});
