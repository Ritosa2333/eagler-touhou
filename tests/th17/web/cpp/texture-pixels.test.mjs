import {testTexturePixels} from '../../../render/texture-pixels.mjs';
import {core, oracle, memory, report, enableOriginalVectorMath} from './helpers.mjs';

testTexturePixels('th17', {
  core, oracle, memory, report, graphicsOracle: enableOriginalVectorMath,
  release: (c, p) => c.deallocate(p),
});
