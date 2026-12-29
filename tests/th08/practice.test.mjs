import test from 'node:test';
import {resolve} from 'node:path';
import {runCpp, sdk} from './portable-cpp.mjs';

// The resurrection case calls the real native dispatcher. Drop the unused
// ECL instruction decoder, whose operand lookup needs the rest of the VM.
const dispatcherFlags = ['-ffunction-sections', '-fdata-sections',
  process.platform === 'darwin' && !sdk ? '-Wl,-dead_strip' : '-Wl,--gc-sections'];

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
  resurrection: ['EclNative', 'Arithmetic', 'GameMath'],
};

for (const port of ['th08', 'th08-mp']) {
  const root = resolve(import.meta.dirname, '../../ports', port);
  for (const [name, game] of Object.entries(cases)) {
    test(port + ' ' + name, t => runCpp(t, name, {
      sourceRoot: resolve(root, 'web/cpp'),
      sources: name === 'practice-replay-export' && port === 'th08-mp'
        ? [resolve(root, 'web/cpp/multiplayer/PlayerResources.cpp')] : [],
      flags: ['-I' + resolve(root, 'portable'), '-ffp-contract=off', '-fno-strict-aliasing',
        ...(name === 'resurrection' ? dispatcherFlags : [])],
      multiplayer: port === 'th08-mp', game,
    }));
  }
}
