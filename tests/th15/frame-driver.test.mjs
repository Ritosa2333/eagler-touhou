import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

const title = 'ports/th15-mp/web/cpp/multiplayer';
test('th15 closes a replay slice before the live tick', t => runFrameTests(t, {
  title, flags: ['-DTH15_MULTIPLAYER=1'],
  sources: ['NetplayRuntime', 'SessionSetup', 'InputLanes'].map(name => title + '/' + name + '.cpp'),
  scenarios: ['tests/th15/frame-driver.cpp'],
}));
