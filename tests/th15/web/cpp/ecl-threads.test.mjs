import * as helpers from './helpers.mjs';
import { testEclThreads } from '../../../gameplay/ecl-threads.mjs';
testEclThreads('TH15', helpers, {
  execute: 0x48e690,
  release: (c, p) => c.release(p),
  functions: ['0x48e690', '0x48ef50', '0x48f010', '0x48f040']
});
