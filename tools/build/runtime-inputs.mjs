import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, relative, resolve, sep} from 'node:path';
import {createHash} from 'node:crypto';

export const printingRuntimeInputs = process.argv.includes('--print-inputs');
export function headerInputs(...directories) {
  return directories.flatMap(directory => readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? headerInputs(path) : /\.(?:h|hpp|inc|inl)$/.test(entry.name) ? [path] : [];
  }));
}
// Feed the same inventory to the object cache, build report and --print-inputs.
export function sdlRuntimeHeaders(commonInclude, files) {
  return [...new Set([
    ...files,
    ...headerInputs(resolve(commonInclude, 'eagler/input')),
    resolve(commonInclude, '../browser/browser-gamepad-input.hpp'),
    resolve(commonInclude, 'eagler/audio/DirectSoundGain.hpp'),
    resolve(commonInclude, 'eagler/audio/SdlPlayback.hpp'),
    resolve(commonInclude, 'eagler/audio/WebSfx.hpp'),
  ])].sort();
}

// Private platform headers live outside the public include tree. Follow their
// quoted fragments per translation unit so a bridge edit only rebuilds its owner.
// A source can also include desktop-only headers inside platform guards.
// Web builds can name their active public includes and still follow private
// fragments transitively, without putting the entire include tree in each key.
export function embeddedInputs(sources, root, read = readFileSync, commonInclude, publicIncludes) {
  const bySource = new Map(), files = new Set();
  for (const source of sources) {
    const unit = resolve(root, source), dependencies = new Set();
    function visit(file) {
      const text = readFileSync(file, 'utf8');
      for (const [, quote, name] of text.matchAll(/^\s*#\s*include\s+(["<])([\w./-]+)[">]/gm)) {
        const shared = commonInclude && name.startsWith('eagler/') && !name.includes('..') &&
          (!publicIncludes || publicIncludes.includes(name));
        const fragment = name.endsWith('.inc') || /^(?:\.\.\/)+platform\/.*\.hpp$/.test(name);
        // Shared include trees can pull in other modules and private browser headers.
        const fromShared = commonInclude && file.startsWith(resolve(commonInclude, '..') + sep);
        if (!shared && !(quote === '"' && (fragment || fromShared && name.endsWith('.hpp')))) continue;
        const path = resolve(shared ? commonInclude : dirname(file), name);
        if (dependencies.has(path) || !existsSync(path)) continue;
        dependencies.add(path);
        files.add(path);
        visit(path);
      }
    }
    visit(unit);
    if (dependencies.size) bySource.set(unit, dependencies);
  }
  return {
    files: [...files].sort(),
    key(file) {
      const paths = bySource.get(resolve(root, file));
      if (!paths) return '';
      const hash = createHash('sha256');
      for (const path of paths) hash.update(path).update(read(path));
      return hash.digest('hex');
    },
  };
}

export async function printRuntimeInputs({workspace, root, sources, headers, flags}) {
  if (!printingRuntimeInputs) return;
  const name = path => relative(workspace, resolve(root, path)).split(sep).join('/');
  const units = [...new Set(sources.map(name))].sort();
  const fragments = embeddedInputs(sources, root).files.map(name);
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
