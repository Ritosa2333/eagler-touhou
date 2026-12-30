import {resolve} from 'node:path';
import test from 'node:test';
import {targets} from '../../tools/ports/inputs.mjs';
import {runInputCase} from '../input/portable-cpp.mjs';

for (const game of ['th08', 'th10', 'th11', 'th15']) {
  for (const {directory} of targets({game, variant: process.env.EAGLER_PORT_CHECK_VARIANT})) {
    const port = directory.split('/').at(-1);
    test(port + ' keeps single-step Web cadence at rounded 60 Hz timestamps', () =>
      runInputCase(port, resolve(import.meta.dirname, 'check-frame-cadence.cpp'), ['-D__EMSCRIPTEN__=1']));
  }
}
