import test from 'node:test';
import {runNativeCpp} from '../../../th128/native.mjs';
import {native} from './projected-core.mjs';

test('th128 co-op scales only the current boss phase above its threshold', () => {
  runNativeCpp([new URL('coop-boss-health.cpp', import.meta.url)], {includes: [native]});
});
