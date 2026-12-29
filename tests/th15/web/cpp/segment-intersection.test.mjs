import * as helpers from './helpers.mjs';
import { testSegmentIntersection } from '../../../gameplay/segment-intersection.mjs';
testSegmentIntersection('TH15', helpers, {
  intersect: 0x405940,
  release: (c, p) => c.release(p),
  functions: ['0x405940']
});
