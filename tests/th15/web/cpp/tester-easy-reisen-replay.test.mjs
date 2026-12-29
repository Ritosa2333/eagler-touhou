import test from 'node:test';
import {report} from './helpers.mjs';
import {readProcessCapture,compareSixStages} from './process-capture.mjs';

test('TH15 supplied Reisen Easy Legacy replay preserves original executable gameplay state through all six stages', async () => {
  const capture = readProcessCapture({
    replay: 'reference/replays/tester-easy-reisen.rpy',
    trace: 'reference/native/tester-easy-reisen-frames.bin',
    words: 20,
    replayHash: '5d43f9d2b21b04386af99313fb690aff968560cb236693e13b22d78089444e24',
    traceHash: '7c15fa004580f63aaef3ab7759f3d37e76bd60ff5085cefbbb1cc699d9cac437',
  });
  const run = await compareSixStages(capture, {minimumChecks:14000});
  report('tester-easy-reisen-replay', {
    passed:true, ...capture.hashes, ...run,
    scope:'Atomic end-of-frame captures from an isolated real original 1.00b process with update/draw callbacks retained. Only presentation waits and device Present were bypassed for diagnostic speed. Comparison covers all 14 gameplay fields: replay input, exact player position/state, score, deaths, life/Bomb stock, power, gameplay RNG seed/call count, enemies and visible bullets; life/Bomb pieces and extend tier are also exact. Initial/transition loading and out-of-stream stage labels are excluded. Browser lifecycle and live rendering are validated separately.',
  });
});
