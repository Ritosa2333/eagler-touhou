import * as helpers from './helpers.mjs';
import { testSegmentIntersection } from '../../../gameplay/segment-intersection.mjs';
testSegmentIntersection('TH17', helpers, {
  intersect: 0x4038d0,
  release: (c, p) => c.deallocate(p),
  functions: ['0x4038d0']
});
