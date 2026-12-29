import {resolve} from 'node:path';
import test from 'node:test';
import {runCpp, sdk} from './portable-cpp.mjs';

for (const port of ['th08', 'th08-mp']) {
  test(port + ' ending, unlocks, touch choices and recorded replay route', async t => {
    const root = resolve(import.meta.dirname, '../../ports', port);
    await runCpp(t, 'ending-controls', {
      sourceRoot: resolve(root, 'web/cpp'),
      multiplayer: port === 'th08-mp',
      game: ['AnmExecutor', 'AnmLibrary', 'AnmRenderer', 'AnmResource', 'Arithmetic', 'Dialogue',
        'Ending', 'GameValues', 'Localization', 'TexturePixels', 'TextureStore', 'TitleSupport', 'Chain',
        'MessageProgram', 'Rng', 'Timer', 'GameMath', 'JapaneseFonts', 'RuntimeOverride'],
      flags: ['-I' + resolve(root, 'portable'), '-DTH_NATIVE_PLATFORM=1', '-DTH_ENABLE_THCRAP=1',
        '-ffp-contract=off', '-fno-strict-aliasing', '-ffunction-sections', '-fdata-sections',
        process.platform === 'darwin' && !sdk ? '-Wl,-dead_strip' : '-Wl,--gc-sections'],
    });
  });
}
