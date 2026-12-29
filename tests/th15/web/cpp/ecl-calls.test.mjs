import * as helpers from './helpers.mjs';
import { testEclCalls } from '../../../gameplay/ecl-calls.mjs';
testEclCalls('TH15', helpers, {
  execute: 0x48ca80,
  release: (c, p) => c.release(p),
  functions: ['0x48ca80', '0x48c800', '0x48f640', '0x48f690']
});
