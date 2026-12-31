import {resolve} from 'node:path';
import test from 'node:test';
import {targets} from '../../tools/ports/inputs.mjs';
import {runInputCase} from '../input/portable-cpp.mjs';

for (const {directory} of targets({game: 'th10', variant: process.env.EAGLER_PORT_CHECK_VARIANT})) {
  const port = directory.split('/').at(-1);
  const include = '-I' + resolve(import.meta.dirname, '../..', directory, 'web/cpp');
  test(port + ' drops missed steps and keeps the paused world at its current pose', () =>
    runInputCase(port, resolve(import.meta.dirname, 'frame-cadence-test.cpp'),
      [include]));
  if (port === 'th10') {
    test('th10 samples each deadline once even when a previous callback was slow', () =>
      runInputCase(port, resolve(import.meta.dirname, 'frame-timing-test.cpp'),
        [include, '-DTH_NATIVE_PLATFORM=1']));
  }
}
