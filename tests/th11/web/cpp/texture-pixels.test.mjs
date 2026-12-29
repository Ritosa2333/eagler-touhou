import {testTexturePixels} from '../../../render/texture-pixels.mjs';
import {core, oracle, memory, report} from './helpers.mjs';
import {graphicsOracle} from './graphics-oracle.mjs';

testTexturePixels('th11', {core, oracle, memory, report, graphicsOracle, formatCount: 5});
