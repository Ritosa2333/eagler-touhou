import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

test('th10 multiplayer recovery, generation fences and Replay commits', t => runFrameTests(t, {
  title: 'ports/th10-mp/web/cpp/multiplayer',
  sources: [
    'ports/th10-mp/web/cpp/multiplayer/CooperativeRules.cpp',
    'common/core/netplay/RollbackJournal.cpp',
    'ports/th10-mp/web/cpp/multiplayer/NetplayRuntime.cpp',
    'ports/th10-mp/web/cpp/multiplayer/SessionSetup.cpp',
    'ports/th10-mp/web/cpp/multiplayer/ReplayArchive.cpp',
    'ports/th10-mp/web/cpp/game/ApplicationConfig.cpp',
    'common/core/netplay/InputReplay.cpp',
  ],
  scenarios: [
    'tests/th10/cooperative-rules-test.cpp',
    'tests/th10/netplay-runtime-test.cpp',
    'tests/th10/netplay-generation-test.cpp',
    'tests/th10/multiplayer-replay-archive-test.cpp',
  ],
}));
