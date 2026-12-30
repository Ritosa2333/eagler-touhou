import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import {compilerArguments} from './compiler-arguments.mjs';
import {isSourceDependency, parseMakeDependencies, sourceDependencyTool} from './source-dependencies.mjs';
import {sourceObjectPath} from './source-object.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const objectCompilerInputs = Object.freeze([
  import.meta.filename, sourceDependencyTool,
  resolve(import.meta.dirname, 'source-object.mjs'), resolve(import.meta.dirname, 'compiler-arguments.mjs'),
]);

export function createObjectCompiler({
  workspace, cwd, command, env = process.env, objects, headers, sources,
  inputs = [], commonRoot, extraRoots, generated = [], responseDirectory,
}) {
  const [driver, ...args] = command;
  const version = spawnSync(driver, [...args, '-v'], {cwd, env, encoding: 'utf8', windowsHide: true});
  if (version.error) throw version.error;
  if (version.status !== 0) throw new Error(version.stderr || driver + ' -v failed');
  const base = digest(JSON.stringify([cwd, command, version.stdout, version.stderr,
    env.CPATH, env.C_INCLUDE_PATH, env.CPLUS_INCLUDE_PATH, env.EMCC_CFLAGS, headers]));
  mkdirSync(objects, {recursive: true});
  const hashes = new Map();
  const pending = new Map();
  const absolute = file => resolve(cwd, file);
  const tools = new Set([...inputs.map(absolute), ...objectCompilerInputs]);
  const used = new Set(tools);
  function observed(file) {
    if (!hashes.has(file)) hashes.set(file, digest(readFileSync(file)));
    return hashes.get(file);
  }
  for (const file of [...used, ...headers, ...sources]) observed(absolute(file));

  function run(flags) {
    const parameters = responseDirectory
      ? compilerArguments(flags, {compiler: command.at(-1), output: responseDirectory})
      : flags;
    return new Promise((accept, reject) => {
      const child = spawn(driver, [...args, ...parameters], {cwd, env, windowsHide: true, stdio: 'inherit'});
      child.on('error', reject);
      child.on('close', (code, signal) => code === 0 ? accept() : reject(new Error(driver + ' failed: ' + (signal ?? code))));
    });
  }

  function fingerprint(source, object, flags) {
    const make = readFileSync(object + '.d', 'utf8');
    if (!make.startsWith('source:')) return;
    const files = parseMakeDependencies(make).map(absolute);
    if (!files.includes(source)) return;
    const hash = createHash('sha256').update(base).update(JSON.stringify(flags)).update(make);
    hash.update(digest(readFileSync(object)));
    for (const file of files) hash.update(observed(file));
    return {key: hash.digest('hex'), files};
  }

  async function compile(name, flags) {
    const source = absolute(name);
    const object = sourceObjectPath(objects, workspace, source);
    const marker = object + '.key';
    let match;
    try {
      const previous = readFileSync(marker, 'utf8');
      const cached = fingerprint(source, object, flags);
      if (cached?.key === previous) match = cached;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!match) {
      rmSync(marker, {force: true});
      rmSync(object + '.d', {force: true});
      await run([...flags, '-MD', '-MF', object + '.d', '-MT', 'source', '-c', name, '-o', object]);
      match = fingerprint(source, object, flags);
      if (!match) throw new Error('Missing compiler dependencies for ' + name);
      pending.set(marker, match.key);
    }
    for (const file of match.files) used.add(file);
    return object;
  }

  async function compileAll(files, flags, jobs = 4) {
    let next = 0, error;
    const outputs = new Array(files.length);
    async function worker() {
      while (!error && next < files.length) {
        const i = next++;
        try {
          outputs[i] = await compile(files[i], flags);
        } catch (failure) {
          error ??= failure;
        }
      }
    }
    await Promise.all(Array.from({length: jobs}, worker));
    if (error) throw error;
    return outputs;
  }

  async function link(flags) {
    await run(flags);
    const inventory = {};
    for (const file of [...used].sort()) {
      if (hashes.get(file) !== digest(readFileSync(file))) throw new Error('Source changed during build: ' + file);
      if (generated.includes(file)) continue;
      if (tools.has(file) || isSourceDependency(workspace, file, commonRoot, extraRoots)) {
        inventory[relative(workspace, file).replaceAll('\\', '/')] = hashes.get(file);
      }
    }
    for (const [marker, key] of pending) writeFileSync(marker, key);
    return inventory;
  }
  return {compile, compileAll, link};
}
