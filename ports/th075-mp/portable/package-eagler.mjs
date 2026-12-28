import {resolve} from 'node:path';
import {packageTh075Runtime} from '../../../tools/build/th075-runtime.mjs';

await packageTh075Runtime(resolve(import.meta.dirname, '..'), 'multiplayer');
