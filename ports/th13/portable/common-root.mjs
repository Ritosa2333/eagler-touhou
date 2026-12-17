import {existsSync} from 'node:fs';
import {resolve} from 'node:path';

export const commonRoot = resolve(process.env.EAGLER_COMMON_ROOT || resolve(import.meta.dirname, '../../../common'));
export const commonInclude = resolve(commonRoot, 'include');
if (!existsSync(resolve(commonInclude, 'eagler'))) throw Error('Shared common source is missing');
