import {webTarget} from '../../runtime/web-target.mjs';
import {resolve} from 'node:path';
export const {web: root, fixtures, multiplayer, load} = webTarget('th17');
export const output = resolve(process.env.TH17_CORE_TEST_OUTPUT || resolve(root, 'artifacts/cpp'));
