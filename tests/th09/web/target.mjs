import {resolve} from 'node:path';
import {webTarget} from '../../runtime/web-target.mjs';

export const {web: root, fixtures, load} = webTarget('th09');
export const output = resolve(process.env.TH09_CORE_TEST_OUTPUT || resolve(root, 'artifacts/cpp'));
