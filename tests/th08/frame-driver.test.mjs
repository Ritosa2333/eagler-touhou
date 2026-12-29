import {join, resolve} from 'node:path';
import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';
import {common, cpp, runCpp, sdk} from './portable-cpp.mjs';

const title = join(cpp, 'multiplayer');
const core = join(common, 'core/netplay');
const sessions = [join(title, 'SessionSetup.cpp'), join(title, 'NetplayRuntime.cpp')];
const transport = ['NetplayProtocol', 'NetplayCore', 'NetplaySession'].map(name => join(core, name + '.cpp'));
const replay = [join(title, 'ReplayArchive.cpp'), join(core, 'InputReplay.cpp')];
const baseline = process.env.TH08_NETPLAY_BASELINE;

test('th08 catches up to on-time input, closes correction and replays only confirmed frames', async t => {
  if (!sdk && !baseline) {
    return runFrameTests(t, {
      title, sources: [...sessions, ...replay],
      scenarios: ['netplay-runtime', 'replay-archive'].map(name => join(import.meta.dirname, name + '-test.cpp')),
    });
  }

  // Keep a frozen runtime pair isolated from the current Replay and capture owners.
  const runtime = baseline ? resolve(baseline) : title;
  await t.test('netplay-runtime', child => runCpp(child, 'netplay-runtime', {
    flags: ['-I' + runtime],
    sources: [join(title, 'SessionSetup.cpp'), join(runtime, 'NetplayRuntime.cpp'), ...transport],
  }));
  await t.test('replay-archive', child => runCpp(child, 'replay-archive', {
    sources: [...sessions, ...transport, ...replay],
  }));
});

test('th08 reuses sent captures across an early stage boundary and commits only simulated frames', t => {
  // This test supplies its own recording transport to observe packets emitted by NetworkConnection.
  const connection = process.env.TH08_CONNECTION_BASELINE
    ? resolve(process.env.TH08_CONNECTION_BASELINE) : join(title, 'NetworkConnection.cpp');
  return runCpp(t, 'network-capture-boundary', {
    sources: [connection, ...sessions, ...transport, join(core, 'SessionChannel.cpp')],
  });
});

test('th08 ECL rollback ignores padding and preserves adjacent script state',
  t => runCpp(t, 'canonical-context', {flags: ['-Wno-invalid-offsetof']}));

test('th08 keeps queued UI releases immutable across a blackout, combat and a new run',
  t => runCpp(t, 'confirmed-ui-input', {sources: [...sessions, ...transport]}));

test('th08 sends fresh touch motion through the native analog input path',
  t => runCpp(t, 'fresh-touch', {
    game: ['PlayerMovement', 'Arithmetic'], flags: ['-ffp-contract=off'],
    sources: [join(title, 'AnalogMovement.cpp'), ...transport],
  }));
