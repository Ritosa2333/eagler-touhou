import {resolve} from 'node:path';
import test from 'node:test';
import {runCpp, sdk} from './portable-cpp.mjs';

for (const port of ['th08', 'th08-mp']) {
  test(port + ' resurrection announcement localization, flags and rejection', t =>
    runCpp(t, 'resurrection-name', {
      sourceRoot: resolve(import.meta.dirname, '../../ports', port, 'web/cpp'),
      multiplayer: port === 'th08-mp',
      game: ['EclNative', 'Arithmetic', 'GameMath'],
      flags: ['-ffp-contract=off', '-fno-strict-aliasing', '-ffunction-sections', '-fdata-sections',
        process.platform === 'darwin' && !sdk ? '-Wl,-dead_strip' : '-Wl,--gc-sections'],
    }));
}
