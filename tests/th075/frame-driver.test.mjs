import test from 'node:test';
import {runFrameTests, runWasiFrames, wasiCompiler} from '../runtime/frame-driver.mjs';

const title = 'ports/th075-mp/web/cpp';
const scenario = 'tests/th075/frame-driver.cpp';
test('TH075 delay, rollback, sound and input use the same battle cursor', t =>
  runFrameTests(t, {title, sources: [], scenarios: [scenario]}));

if (wasiCompiler) test('TH075 paired sessions in WASI', () =>
  runWasiFrames({title, source: scenario, units: ['NetplayProtocol', 'NetplaySession', 'SessionChannel']}));
