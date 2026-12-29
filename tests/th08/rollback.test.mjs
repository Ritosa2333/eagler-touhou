import {join} from 'node:path';
import test from 'node:test';
import {cpp, runCpp} from './portable-cpp.mjs';

test('th08 audio emits corrected events once and fences output failures',
  t => runCpp(t, 'audio-events', {sources: [join(cpp, 'multiplayer/AudioEvents.cpp')]}));

test('th08 file writes wait for confirmation and simulation before leaving rollback history',
  t => runCpp(t, 'file-events', {sources: [join(cpp, 'multiplayer/FileEvents.cpp')]}));

test('th08 live bullet rewind includes cancellation animation and inactive bytes',
  t => runCpp(t, 'live-bullet-snapshot', {flags: ['-Wno-invalid-offsetof']}));
