import {resolve} from 'node:path';

export const portRoot = resolve(process.env.TH08_LAB_PORT_ROOT ?? resolve(import.meta.dirname, '../../../ports/th08'));
