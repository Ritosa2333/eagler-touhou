import {resolve} from 'node:path';
import {buildTh05Runtime} from '../../../tools/build/th05-runtime.mjs';

await buildTh05Runtime(resolve(import.meta.dirname, '..'));
