import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, relative, resolve, sep} from 'node:path';
import {sdlProgramFiles} from '../contracts/product-catalog.mjs';
import {sha256} from './read-sdl-build.mjs';

export function writeSdlPackage(out, game, contents) {
  const inventory = 'runtime-files.json';
  const previous = resolve(out, inventory);
  const obsolete = new Set();
  if (existsSync(previous)) {
    const record = JSON.parse(readFileSync(previous, 'utf8'));
    if (record.game === game && record.schema === 'eagler-touhou/runtime-directory/1') {
      const {loader, wasm} = sdlProgramFiles(game, name => Object.hasOwn(record.files, name));
      const retired = [loader, wasm];
      if (game === 'th08' && Object.hasOwn(record.files, 'fonts/msgothic.ttc')) retired.push('fonts/msgothic.ttc');
      for (const name of retired) {
        if (Object.hasOwn(contents, name) || !existsSync(resolve(out, name))) continue;
        if (sha256(readFileSync(resolve(out, name))) !== record.files[name].sha256)
          throw Error('Modified previous program in output: ' + name);
        obsolete.add(name);
      }
    }
  }
  if (existsSync(out)) {
    for (const path of readdirSync(out, {recursive: true, withFileTypes: true})) {
      if (path.isDirectory()) continue;
      const name = relative(out, resolve(path.parentPath, path.name)).split(sep).join('/');
      if (name === inventory || Object.hasOwn(contents, name) || obsolete.has(name)) continue;
      throw Error('Unexpected file in output; select a clean output directory: ' + name);
    }
  }
  const files = {};
  for (const [name, bytes] of Object.entries(contents)) {
    const path = resolve(out, name);
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, bytes);
    const actual = readFileSync(path);
    files[name] = {bytes: actual.length, sha256: sha256(actual)};
  }
  for (const name of obsolete) rmSync(resolve(out, name), {force: true});
  writeFileSync(previous, JSON.stringify({schema: 'eagler-touhou/runtime-directory/1', game, files}, null, 2) + '\n');
  return Object.keys(files).length;
}
