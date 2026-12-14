import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, parse as splitPath, relative, resolve, sep} from 'node:path';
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
    ...headerInputs(resolve(commonInclude, 'eagler/audio')),
    resolve(commonInclude, '../browser/browser-gamepad-input.hpp'),
  ])].sort();
}

// Three-valued #if evaluation under the Web configuration. A macro the build
// flags do not decide makes the whole expression unknown.
function condition(text, macros) {
  const tokens = text.replace(/\/\*.*?\*\//g, ' ').match(/&&|\|\||\w+|[^\s\w]/g) ?? [];
  let at = 0;
  const value = () => {
    const token = tokens[at++];
    if (token === '(') { const inner = sum(); at++; return inner; }
    if (token === '!') { const inner = value(); return inner === null ? null : !inner; }
    if (token === 'defined') {
      const parenthesised = tokens[at] === '(';
      if (parenthesised) at++;
      const name = tokens[at++];
      if (parenthesised) at++;
      return macros.has(name) ? true : null;
    }
    if (/^\d+$/.test(token ?? '')) return Number(token) !== 0;
    return macros.has(token) ? macros.get(token) !== '0' : null;
  };
  // An operator this does not model leaves the rest undecided.
  const both = (a, b) => a === false || b === false ? false : a === null || b === null ? null : true;
  const either = (a, b) => a === true || b === true ? true : a === null || b === null ? null : false;
  const product = () => { let first = value(); while (tokens[at] === '&&') { at++; first = both(first, value()); } return first; };
  const sum = () => { let first = product(); while (tokens[at] === '||') { at++; first = either(first, product()); } return first; };
  const result = sum();
  return at === tokens.length ? result : null;
}

const directive = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif|include|define|undef)\b\s*(.*)$/m;
const literal = /^(?:"([^"\n]+)"|<([^>\n]+)>)\s*$/;
function addLiteral(literals, name, value) {
  const match = literal.exec(value);
  if (!match) return false;
  if (!literals.has(name)) literals.set(name, new Set());
  const size = literals.get(name).size;
  literals.get(name).add([match[1] ? '"' : '<', match[1] ?? match[2]]);
  return literals.get(name).size !== size;
}

// Repository files the Emscripten configuration compiles: follow angle and quoted
// includes from the translation units with the build's own -I and -D flags. Only the
// -D macros and __EMSCRIPTEN__ decide a branch; a condition that still depends on
// another macro keeps both branches, so nothing the compiler reads is left out and an
// undefined build option is over-listed. An include spelled as a macro follows every
// literal that the flags or a reached file gives that name.
export function compiledInputs(sources, flags, repository) {
  const base = resolve(repository) + sep, macros = new Map([['__EMSCRIPTEN__', '1']]);
  const literals = new Map(), directories = [], forced = [];
  let named = 0;
  for (let at = 0; at < flags.length; at++) {
    const flag = flags[at];
    if (flag.startsWith('-I')) directories.push(resolve(flag.slice(2)));
    else if ((flag === '-include' || flag === '-imacros') && flags[at + 1]) forced.push(resolve(flags[++at]));
    else if (flag.startsWith('-D')) {
      const body = flag.slice(2), equal = body.indexOf('=');
      const name = equal < 0 ? body : body.slice(0, equal), value = equal < 0 ? '1' : body.slice(equal + 1);
      macros.set(name, value);
      if (addLiteral(literals, name, value)) named++;
    }
  }
  const parsed = new Map();
  const parse = file => {
    if (parsed.has(file)) return parsed.get(file);
    const entry = {operations: [], undefs: new Set()};
    parsed.set(file, entry);
    if (!existsSync(file) || !statSync(file).isFile()) return entry;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = directive.exec(line);
      if (!match) continue;
      const [, kind, text] = match;
      if (kind === 'define') {
        const macro = /^(\w+)(.*)$/.exec(text);
        if (macro && addLiteral(literals, macro[1], macro[2].trim())) named++;
      } else if (kind === 'undef') entry.undefs.add(text.trim());
      else if (kind === 'include') {
        const bracketed = /^([<"])([^>"]+)[>"]/.exec(text), macro = bracketed ? null : /^(\w+)\s*$/.exec(text);
        if (bracketed) entry.operations.push(['include', bracketed[1], bracketed[2]]);
        else if (macro) entry.operations.push(['include', null, macro[1]]);
      } else entry.operations.push(['control', kind, text.replace(/\/\/.*$/, '').trim()]);
    }
    return entry;
  };
  const spellings = new Map();
  // A staged legacy source has its include spelling fixed, so a path that misses
  // only by letter case still names that file.
  const folded = path => {
    const root = splitPath(path).root;
    return relative(root, path).replaceAll('\\', '/').split('/').reduce((at, part) => {
      if (at === null) return null;
      if (!spellings.has(at)) {
        const entries = new Map();
        if (existsSync(at) && statSync(at).isDirectory()) for (const entry of readdirSync(at)) if (!entries.has(entry.toLowerCase())) entries.set(entry.toLowerCase(), entry);
        spellings.set(at, entries);
      }
      const entry = spellings.get(at).get(part.toLowerCase());
      return entry ? resolve(at, entry) : null;
    }, root);
  };
  const isFile = path => !!path && existsSync(path) && statSync(path).isFile();
  const located = new Map();
  const locate = (bracket, name, from) => {
    name = name.replaceAll('\\', '/');
    const key = bracket + name + '\0' + from;
    if (!located.has(key)) {
      // Angle includes search the -I directories only, like the compiler.
      const candidates = [...(bracket === '"' ? [resolve(from, name)] : []), ...directories.map(directory => resolve(directory, name))];
      located.set(key, candidates.find(isFile) ?? candidates.map(folded).find(isFile));
    }
    return located.get(key);
  };
  const reach = decided => {
    const cache = new Map(), reached = new Set(), undefs = new Set();
    const dependencies = file => {
      if (cache.has(file)) return cache.get(file);
      const found = new Set();
      cache.set(file, found);
      const {operations, undefs: revoked} = parse(file);
      for (const name of revoked) undefs.add(name);
      // A level's state is true, false or undecided, and is active unless an
      // enclosing level is false.
      const stack = [{state: true, taken: false, possible: true}];
      for (const [type, first, text] of operations) {
        const top = stack.at(-1), parent = stack.at(-2)?.state ?? true;
        if (type === 'control') {
          if (first === 'if' || first === 'ifdef' || first === 'ifndef') {
            const tested = first === 'if' ? condition(text, decided) : decided.has(text) ? true : null;
            const state = first === 'ifndef' && tested !== null ? !tested : tested;
            stack.push({state: parent === false ? false : state, taken: state === true, possible: state !== false});
          } else if (first === 'elif') {
            if (top.taken) top.state = false;
            else {
              const state = condition(text, decided);
              if (state === true) top.taken = true;
              top.possible ||= state !== false;
              top.state = parent === false ? false : state;
            }
          } else if (first === 'else') top.state = top.taken ? false : top.possible ? null : true;
          else if (stack.length > 1) stack.pop();
          continue;
        }
        if (stack.some(level => level.state === false)) continue;
        for (const [bracket, name] of first ? [[first, text]] : literals.get(text) ?? []) {
          const target = locate(bracket, name, dirname(file));
          if (target) found.add(target);
        }
      }
      return found;
    };
    const visit = file => {
      for (const next of dependencies(file)) {
        if (reached.has(next)) continue;
        reached.add(next);
        visit(next);
      }
    };
    // A forced include is read before every unit and is an input in its own right.
    forced.forEach(file => { reached.add(file); visit(file); });
    sources.forEach(visit);
    return {reached, undefs};
  };
  let result;
  // Repeat while the traversal learns a macro literal, or a reached file undefines
  // a decided macro, which then decides nothing.
  for (let settled = false; !settled;) {
    const known = named;
    result = reach(macros);
    const revoked = [...macros.keys()].filter(name => result.undefs.has(name));
    for (const name of revoked) macros.delete(name);
    settled = known === named && !revoked.length;
  }
  return [...result.reached].filter(file => file.startsWith(base));
}

// Hand-maintained inventories name the headers a runtime opted into. Add what its
// translation units reach on their own, keeping the order stable for cache keys.
// Files the build already follows per unit keep that narrower invalidation.
export function addCompiledInputs(inventory, sources, flags, repository, perUnit = []) {
  const known = new Set([...inventory, ...perUnit]);
  for (const file of compiledInputs(sources, flags, repository)) {
    if (!known.has(file)) { known.add(file); inventory.push(file); }
  }
  return inventory.sort();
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
