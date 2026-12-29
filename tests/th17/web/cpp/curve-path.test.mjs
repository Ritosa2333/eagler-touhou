import * as helpers from './helpers.mjs';
import { testCurvePath } from '../../../gameplay/curve-path.mjs';
testCurvePath('TH17', helpers, {
  evaluate: 0x43d3c0,
  preceding: 0x43d830,
  functions: ['0x43d3c0', '0x43d830']
});
