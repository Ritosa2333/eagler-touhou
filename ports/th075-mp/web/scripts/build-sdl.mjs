import {resolve} from 'node:path';
import {buildTh075Runtime} from '../../../../tools/build/th075-runtime.mjs';

await buildTh075Runtime(resolve(import.meta.dirname, '../..'), 'multiplayer');
