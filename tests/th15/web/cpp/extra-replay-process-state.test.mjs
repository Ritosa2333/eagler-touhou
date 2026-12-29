import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from './helpers.mjs';
import {readProcessCapture,compareProcessStage} from './process-capture.mjs';

test('TH15 Extra complete diagnostic replay preserves all original gameplay state and per-frame bullet lifetimes', async () => {
  const capture = readProcessCapture({
    replay: 'artifacts/native-process-extra/extra-probe.rpy',
    trace: 'artifacts/native-process-extra/native-extra-frames.bin',
    words: 16,
  });
  const {checks, frames} = await compareProcessStage(capture, {stage:7, character:1}, {invulnerable:true});
  assert.ok(checks > 100000);
  report('extra-replay-original-process-state', {
    passed:true, ...capture.hashes, checks, frames, firstPreviouslyFailingFrame:48903,
    scope:'Real original 1.00b Extra process and same-format playback through C++ on every sampled frame, including all Extra boss phases. Diagnostic Marisa shoot/focus input, matching test-only invulnerability and suppressed physical presentation waits. All 14 state fields including visible bullet count are exact. Actual tester Extra replay was not provided; this does not prove every possible character/input path.',
  });
});
