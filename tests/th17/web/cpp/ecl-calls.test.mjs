import * as helpers from './helpers.mjs';
import { testEclCalls } from '../../../gameplay/ecl-calls.mjs';
testEclCalls('TH17', helpers, {
  execute: 0x478a70,
  release: (c, p) => c.deallocate(p),
  functions: ['0x478a70', '0x478730', '0x47b140', '0x47b100']
});
