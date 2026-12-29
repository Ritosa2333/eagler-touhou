import {readFileSync} from 'node:fs';
import {openTh128Dat} from '../../../ports/th128/site/runtime/th128-dat.mjs';

export function gameArchive() {
  if (!process.env.TH128_TEST_ARCHIVE) throw Error('Set TH128_TEST_ARCHIVE to a local th128.dat');
  return openTh128Dat(readFileSync(process.env.TH128_TEST_ARCHIVE));
}
