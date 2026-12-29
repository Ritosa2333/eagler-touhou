// TH08_DATA=/path/to/th08.dat node --test tests/th08/retail-data.mjs
// The same PBGZ archive is also distributed locally as th08.data.
import {closeSync, openSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {runCpp, sdk} from './portable-cpp.mjs';

const data = process.env.TH08_DATA ?? process.env.TH08_MP_DATA;
if (!data) throw Error('Set TH08_DATA to your local th08.dat or th08.data');

for (const port of ['th08', 'th08-mp']) {
  test(port + ' streamed archive and transition preload ownership', async t => {
    const stdin = openSync(data, 'r');
    t.after(() => closeSync(stdin));
    await runCpp(t, 'retail-data', {
      stdin,
      sourceRoot: resolve(import.meta.dirname, '../../ports', port, 'web/cpp'),
      multiplayer: port === 'th08-mp',
      game: ['Archive', 'Lzss', 'ResourceCrypt', 'AnmLibrary', 'AnmResource',
        'TextureStore', 'TexturePixels', 'Arithmetic'],
      flags: ['-ffp-contract=off', '-fno-strict-aliasing', '-ffunction-sections',
        '-fdata-sections', process.platform === 'darwin' && !sdk
          ? '-Wl,-dead_strip' : '-Wl,--gc-sections'],
    });
  });
}
