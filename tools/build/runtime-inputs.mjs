import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, relative, resolve, sep} from 'node:path';
import {createHash} from 'node:crypto';

export const printingRuntimeInputs = process.argv.includes('--print-inputs');
export function headerInputs(...directories) {
  return directories.flatMap(directory => readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? headerInputs(path) : /\.(?:h|hpp|inc)$/.test(entry.name) ? [path] : [];
  }));
}
// Feed the same inventory to the object cache, build report and --print-inputs.
export function sdlRuntimeHeaders(commonInclude, files) {
  return [...new Set([
    ...files,
    ...headerInputs(resolve(commonInclude, 'eagler/input')),
    resolve(commonInclude, '../browser/browser-gamepad-input.hpp'),
    resolve(commonInclude, 'eagler/audio/WebSfx.hpp'),
  ])].sort();
}

export async function printRuntimeInputs({workspace, root, sources, headers, flags}) {
  if (!printingRuntimeInputs) return;
  const name = path => relative(workspace, resolve(root, path)).split(sep).join('/');
  const units = [...new Set(sources.map(name))].sort();
  // Local include fragments ship inside translation units and affect the runtime cache.
  const fragments = units.flatMap(unit => {
    const file = resolve(workspace, unit);
    return [...readFileSync(file,'utf8').matchAll(/^\s*#include\s+"([\w.-]+\.inc)"/gm)]
      .map(match => resolve(dirname(file), match[1])).filter(existsSync).map(name);
  });
  const inputs = [...new Set([...units, ...headers.map(name), ...fragments])].sort();
  const files = Object.fromEntries(inputs.map(path => {
    const bytes = readFileSync(resolve(workspace, path));
    return [path, {bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')}];
  }));
  const output=JSON.stringify({schema: 'eagler-touhou/runtime-inputs/1',
    directory: workspace.split(sep).at(-1), translationUnits: units, inputs: files,
    compilerFlags: flags}, null, 2)+'\n';
  await new Promise((accept,reject)=>process.stdout.write(output,error=>error?reject(error):accept()));
  process.exit(0);
}
