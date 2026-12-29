import {checkout, webTarget} from '../../runtime/web-target.mjs';
import {resolve} from 'node:path';
export const {web: root, fixtures, multiplayer, load} = webTarget('th15');
export const output = resolve(process.env.TH15_CORE_TEST_OUTPUT || resolve(root, 'artifacts/cpp'));
export const archivePath = process.env.TH15_TEST_ARCHIVE || resolve(root, '../[th15] 东方绀珠传 (汉化版+日文版)/th15.dat');

export {checkout as repo, output as coreOutput};
export const web = resolve(root);
export const port = resolve(root, '..');
