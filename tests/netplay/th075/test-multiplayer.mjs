import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import test from 'node:test';
import {runFrameTests, runWasiFrames, wasiCompiler} from '../../runtime/frame-driver.mjs';

test('TH075 browser switches from ordinary play to the room clock', () =>
  execFileSync(process.execPath, [resolve(import.meta.dirname, '../../runtime/th075/browser-clock.mjs'), '--multiplayer'],
    {stdio: 'inherit'}));

const title = 'ports/th075-mp/web/cpp';
const scenario = 'tests/netplay/th075/delay-session-test.cpp';
test('TH075 delay, rollback, sound and input use the same battle cursor', t =>
  runFrameTests(t, {title, sources: [], scenarios: [scenario]}));

if (wasiCompiler) test('TH075 paired sessions in WASI', () =>
  runWasiFrames({title, source: scenario, units: ['NetplayProtocol', 'NetplaySession', 'SessionChannel']}));
