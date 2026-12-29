import * as helpers from './helpers.mjs';
import { testEclThreads } from '../../../gameplay/ecl-threads.mjs';
testEclThreads('TH17', helpers, {
  execute: 0x47a940,
  release: (c, p) => c.deallocate(p),
  functions: ['0x47a940', '0x47ad70', '0x47b140', '0x47b100']
});
