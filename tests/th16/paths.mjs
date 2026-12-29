import {resolve} from 'node:path';

export const here = import.meta.dirname;
export const monorepo = resolve(here, '../..');
export const dat = process.env.TH16_DAT ?? resolve(monorepo, 'games/th16/original/th16.dat');
export const exe = process.env.TH16_EXE ?? resolve(monorepo, 'games/th16/original/th16.exe');
export const harness = process.env.TH16_HARNESS ?? resolve(monorepo, 'artifacts/tests/th16/harness');
