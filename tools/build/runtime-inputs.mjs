import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, relative, resolve, sep} from 'node:path';
import {createHash} from 'node:crypto';
import {parseMakeDependencies} from './source-dependencies.mjs';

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
    ...headerInputs(resolve(commonInclude, 'eagler/audio')),
    resolve(commonInclude, '../browser/browser-gamepad-input.hpp'),
  ])].sort();
}

// Keep SDK-free input reporting conservative. Actual compilation records its depfile.
export function addSharedHeaders(inventory, common) {
  const inputs = headerInputs(resolve(common, 'include'), resolve(common, 'platform'),
    resolve(common, 'core'), resolve(common, 'src'), resolve(common, 'browser'));
  const known = new Set(inventory);
  for (const path of inputs) if (!known.has(path)) inventory.push(path);
  return inventory.sort();
}

// Read the dependency list from the compiler that also produced the cached object.
export function webObjectCacheKey(object, key, cwd, required = false) {
  try {
    const paths = parseMakeDependencies(readFileSync(object + '.d', 'utf8'));
    if (!paths.length) throw Error('Empty compiler dependency list: ' + object);
    const hash = createHash('sha256').update(key);
    for (const path of paths) {
      const digest = createHash('sha256').update(readFileSync(resolve(cwd, path))).digest();
      hash.update(digest);
    }
    return hash.digest('hex');
  } catch (error) {
    if (!required && error.code === 'ENOENT') return null;
    throw error;
  }
}

// Private platform headers live outside the public include tree. Follow their
// quoted fragments per translation unit so a bridge edit only rebuilds its owner.
export function embeddedInputs(sources, root, read = readFileSync) {
  const bySource = new Map(), files = new Set();
  for (const source of sources) {
    const unit = resolve(root, source), dependencies = new Set();
    function visit(file) {
      const text = readFileSync(file, 'utf8');
      for (const [, name] of text.matchAll(/^\s*#\s*include\s+"([\w./-]+)"/gm)) {
        if (!name.endsWith('.inc') && !/^(?:\.\.\/)+platform\/.*\.hpp$/.test(name)) continue;
        const path = resolve(dirname(file), name);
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
