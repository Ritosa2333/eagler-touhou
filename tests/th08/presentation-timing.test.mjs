import test from 'node:test';
import {resolve} from 'node:path';
import {runCpp} from './portable-cpp.mjs';

for (const port of ['th08', 'th08-mp']) {
  const root = resolve(import.meta.dirname, '../../ports', port);
  const options = {
    sourceRoot: resolve(root, 'web/cpp'), multiplayer: port === 'th08-mp',
    flags: ['-I' + resolve(root, 'portable'), '-DTH_NATIVE_PLATFORM=1', '-ffp-contract=off'],
  };
  test(port + ' keeps one logic step per callback and clears pause debt',
    t => runCpp(t, 'frame-cadence', options));
  test(port + ' interpolates draw samples without mutating the current animation',
    t => runCpp(t, 'presentation-visual', options));
  const renderer = process.env.TH_RENDERER_OBJECT;
  test(port + ' renders fractional sprite positions without changing simulation coordinates',
    t => runCpp(t, 'subpixel', {
      ...options, game: ['Arithmetic', 'GameMath', 'GraphicsMath', 'Camera', ...(renderer ? [] : ['AnmRenderer'])],
      sources: renderer ? [resolve(renderer)] : [],
    }));
}
