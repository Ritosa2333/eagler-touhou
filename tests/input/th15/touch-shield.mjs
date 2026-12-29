import {resolve} from 'node:path';
import {runInputCase} from '../portable-cpp.mjs';

const selected = process.env.TH15_TEST_PORT;
if (selected !== undefined && selected !== 'th15' && selected !== 'th15-mp')
  throw Error('TH15_TEST_PORT must be th15 or th15-mp');

for (const port of selected ? [selected] : ['th15', 'th15-mp']) {
  await runInputCase(port, resolve(import.meta.dirname, 'touch-shield.cpp'));
  await runInputCase(port, resolve(import.meta.dirname, '../touch-bomb-check.cpp'), ['-DTH_TOUCH_BOMB_STANDALONE']);
  await runInputCase(port, resolve(import.meta.dirname, '../../replay/touch-motion.cpp'));
}
