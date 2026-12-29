import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

const title = 'ports/th09/web/cpp/multiplayer';
test('th09 post-presentation recovery, independent charge history and capture ownership', t =>
  runFrameTests(t, {
    title, sources: [title + '/RollbackSession.cpp'],
    scenarios: ['session', 'charge-session', 'adonis', 'mobile-prediction'].map(name => 'tests/th09/' + name + '.cpp'),
  }));
