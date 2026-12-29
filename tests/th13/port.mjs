import {variants} from './variants.mjs';

if (variants.length !== 1) throw Error('请在 ports/th13 或 ports/th13-mp 运行');
export const [{port}] = variants;
