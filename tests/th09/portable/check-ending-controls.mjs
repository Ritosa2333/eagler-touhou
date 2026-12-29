import {resolve} from 'node:path';
import {runInputCase} from '../../input/portable-cpp.mjs';

const game = resolve(import.meta.dirname, '../../../ports/th09/web/cpp/game');
const sources = ['AnmExecutor', 'AnmResource', 'Rng', 'Timer', 'GameMath',
  'GameResources', 'Localization', 'RuntimeOverride', 'Ending'];

await runInputCase('th09', resolve(import.meta.dirname, 'ending-controls-check.cpp'), [
  '-DTH_NATIVE_PLATFORM=1', '-DTH_ENABLE_THCRAP=1',
  ...sources.map(name => resolve(game, name + '.cpp')),
], {discardUnused: true});
