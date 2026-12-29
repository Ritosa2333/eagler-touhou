import {checkout, webTarget} from '../../runtime/web-target.mjs';
import {resolve} from 'node:path';
export const {web: root, fixtures, multiplayer, load} = webTarget('th11');
export const output = resolve(process.env.TH11_CORE_TEST_OUTPUT || resolve(root, 'artifacts/cpp'));
export const archivePath = process.env.TH11_TEST_ARCHIVE || resolve(root, '../[th11] 东方地灵殿 (汉化版+日文版)/th11.dat');

export {checkout as repo};
export const port = resolve(root, '..');
