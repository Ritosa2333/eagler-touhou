import {checkout, webTarget} from '../../runtime/web-target.mjs';
import {resolve} from 'node:path';
export const {web: root, fixtures, multiplayer, load} = webTarget('th17');
export const output = resolve(process.env.TH17_CORE_TEST_OUTPUT || resolve(root, 'artifacts/cpp'));

export {checkout as repo, output as coreOutput};
export const web = resolve(root);
export const port = resolve(root, '..');
export const replayRoot = resolve(web, process.env.TH17_REPLAY_ROOT || '../[th17] 东方鬼形兽（汉化版+日文版）');
