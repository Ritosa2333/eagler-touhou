import * as helpers from './helpers.mjs';
import { testEclInterpreter } from '../../../gameplay/ecl-interpreter.mjs';
testEclInterpreter('TH17', helpers, {
  execute: 0x478a70,
  ratePointer: 0x4a0430,
  rate: 0x4b5918,
  rngState: 0x4b7668,
  release: (c, p) => c.deallocate(p),
  functions: ['0x478a70', '0x40d8d0', '0x40d8d0']
});
