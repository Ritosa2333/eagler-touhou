import * as helpers from './helpers.mjs';
import { testCurvePath } from '../../../gameplay/curve-path.mjs';
testCurvePath('TH15', helpers, {
  evaluate: 0x4488d0,
  preceding: 0x448d50,
  functions: ['0x4488d0', '0x448d50']
});
