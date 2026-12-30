import {resolve} from 'node:path';
import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

const cpp = 'ports/th15-mp/web/cpp';
const title = cpp + '/multiplayer';
test('th15 closes a replay slice before the live tick', t => runFrameTests(t, {
  title, flags: ['-DTH15_MULTIPLAYER=1', '-I' + resolve(import.meta.dirname, '../..', cpp)],
  sources: [
    ...['NetplayRuntime', 'SessionSetup', 'InputLanes', 'ReplayArchive'].map(name => title + '/' + name + '.cpp'),
    'common/core/netplay/InputReplay.cpp',
  ],
  scenarios: ['tests/th15/frame-driver.cpp', 'tests/netplay/th15/network-protocol.cpp'],
}));
