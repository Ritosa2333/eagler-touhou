import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const port = process.argv.includes('--multiplayer') ? 'th10-mp' : 'th10';
export const root = resolve(import.meta.dirname, '../../../ports', port);
export const runtimeModule = file => import(pathToFileURL(resolve(root, 'web/sdl-runtime', file)));
export const commonInclude = resolve(process.env.EAGLER_COMMON_ROOT ?? resolve(root, '../../common'), 'include');
export const fixture = name => resolve(import.meta.dirname, name);
export const includes = ['-I'+root, '-I'+resolve(root, 'portable'), '-I'+commonInclude];
export const sdk = process.env.EMSDK ?? resolve(root, 'tools/emsdk');
export function emcc() {
  const compiler = ['upstream', 'install'].map(dir => resolve(sdk, dir, 'emscripten/emcc.py')).find(existsSync);
  if (!compiler) throw Error('Set EMSDK to an installed Emscripten SDK');
  return compiler;
}
