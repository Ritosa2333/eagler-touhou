import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sdlProgramFiles} from '../../../../common/contracts/product-catalog.mjs';

export const program = sdlProgramFiles('th10');

export function frozenProgram(directory) {
  const path = resolve(directory, 'frozen.json');
  if (!existsSync(path)) return program;
  const {files} = JSON.parse(readFileSync(path, 'utf8'));
  return sdlProgramFiles('th10', name => Object.hasOwn(files, name));
}
