import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

const title = 'ports/th13-mp/web/cpp/multiplayer';
test('th13 commits the confirmed part of a sliced correction', t => runFrameTests(t, {
  title, flags: ['-DTH13_MULTIPLAYER=1'],
  sources: ['NetplayRuntime', 'SessionSetup'].map(name => title + '/' + name + '.cpp'),
  scenarios: ['tests/th13/frame-driver.cpp'],
}));
