import test from 'node:test';
import {resolve} from 'node:path';
import {runCpp} from './portable-cpp.mjs';

import {runInputCase} from '../input/portable-cpp.mjs';
import {targets} from '../../tools/ports/inputs.mjs';

for (const {directory} of targets({game:'th08',variant:process.env.EAGLER_PORT_CHECK_VARIANT})) {
  const port = directory.split('/').at(-1);
  const root = resolve(import.meta.dirname, '../../ports', port);
  const options = {
    sourceRoot: resolve(root, 'web/cpp'), multiplayer: port === 'th08-mp',
    flags: ['-I' + resolve(root, 'portable'), '-DTH_NATIVE_PLATFORM=1', '-ffp-contract=off'],
  };
  test(port + ' keeps one logic step per callback and clears pause debt',
    () => runInputCase(port, resolve(import.meta.dirname, '../runtime/check-frame-cadence.cpp'), ['-DHAS_PRESENTATION_GATE']));
  test(port + ' interpolates draw samples without mutating the current animation',
    t => runCpp(t, 'presentation-visual', options));
  const renderer = process.env.TH_RENDERER_OBJECT;
  test(port + ' renders fractional sprite positions without changing simulation coordinates',
    t => runCpp(t, 'subpixel', {
      ...options, game: ['Arithmetic', 'GameMath', 'GraphicsMath', 'Camera', ...(renderer ? [] : ['AnmRenderer'])],
      sources: renderer ? [resolve(renderer)] : [],
    }));
}
