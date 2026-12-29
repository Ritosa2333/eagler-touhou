import test from 'node:test';
import {resolve} from 'node:path';
import {runCpp} from './portable-cpp.mjs';

const cases = {
  'practice-config': ['PracticeConfig'],
  'practice-input': [],
  'practice-history': [],
  'practice-hitbox': [],
  'practice-rsqrt': [],
  'practice-score': ['SpellHistory'],
  'practice-ecl': ['EclProgram'],
  'practice-graphics': ['Arithmetic', 'GameMath', 'GraphicsMath'],
  'practice-replay-export': ['PracticeConfig', 'ReplayExport', 'ReplayRecording', 'ReplayFile', 'ReplayStream',
    'Lzss', 'ProgramVersion', 'Arithmetic', 'Rng'],
  'eagler-touch': [],
  'touch-bomb': [],
  truncate: ['Arithmetic'],
};

for (const port of ['th08', 'th08-mp']) {
  const root = resolve(import.meta.dirname, '../../ports', port);
  for (const [name, game] of Object.entries(cases)) {
    test(port + ' ' + name, t => runCpp(t, name, {
      sourceRoot: resolve(root, 'web/cpp'),
      fixture: name === 'truncate' ? resolve(import.meta.dirname, '../runtime/truncate-test.cpp') : undefined,
      sources: name === 'practice-replay-export' && port === 'th08-mp'
        ? [resolve(root, 'web/cpp/multiplayer/PlayerResources.cpp')] : [],
      flags: ['-I' + resolve(root, 'portable'), '-ffp-contract=off', '-fno-strict-aliasing'],
      multiplayer: port === 'th08-mp', game,
    }));
  }
}
