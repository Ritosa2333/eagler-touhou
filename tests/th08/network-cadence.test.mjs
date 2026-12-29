import test from 'node:test';
import {runCpp} from './portable-cpp.mjs';

test('th08 retries one blocked frame and retains deferred CPU work', t => runCpp(t, 'network-frame-schedule'));
test('th08 input-gap pacing ramps on wall time and resets between games', t => runCpp(t, 'input-gap-pacing'));
test('th08 disconnect diagnostics retain the last frames and 64-bit transport totals',
  t => runCpp(t, 'network-failure'));
