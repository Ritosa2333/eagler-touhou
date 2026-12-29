import * as helpers from './helpers.mjs';
import { testEclInterpreter } from '../../../gameplay/ecl-interpreter.mjs';
testEclInterpreter('TH15', helpers, {
  execute: 0x48ca80,
  ratePointer: 0x4ca620,
  rate: 0x4e73e8,
  rngState: 0x4e9a48,
  release: (c, p) => c.release(p),
  functions: ['0x48ca80', '0x41f010', '0x41f250']
});
