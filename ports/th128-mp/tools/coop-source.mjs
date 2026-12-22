import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';

export const multiplayer = resolve(import.meta.dirname, '..');
export const normal = resolve(multiplayer, '../th128');
export const patchPath = join(multiplayer, 'native/world-coop.patch');
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function readSources(root, folder = 'src') {
  const files = {};
  function visit(path) {
    const dir = join(root, path);
    if (!lstatSync(dir).isDirectory()) throw Error('源码目录不能是链接 | ' + dir);
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const file = path + '/' + entry.name;
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files[file] = readFileSync(join(root, file));
      else throw Error('源码必须是普通文件 | ' + file);
    }
  }
  visit(folder);
  return files;
}

export function hashes(files) {
  return Object.fromEntries(Object.keys(files).sort().map(path => [path, sha(files[path])]));
}

export function writeSources(root, files) {
  for (const [path, bytes] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, bytes, {flag: 'wx'});
  }
}

export function gitFiles(cwd, args, input, statuses = [0]) {
  const env = {...process.env, GIT_CEILING_DIRECTORIES: dirname(cwd)};
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[key];
  const run = spawnSync('git', ['-c', 'core.autocrlf=false', ...args],
    {cwd, env, input, windowsHide: true, maxBuffer: 32 * 1024 * 1024});
  if (run.error) throw run.error;
  if (!statuses.includes(run.status)) throw Error(run.stderr.toString().trim() || 'Git 操作失败');
  return run;
}

export function changedFiles(ordinary, edited) {
  const changed = [];
  for (const path of Object.keys(ordinary)) {
    if (!Object.hasOwn(edited, path)) throw Error('缺少单人底本文件 | ' + path);
    if (!ordinary[path].equals(edited[path])) changed.push(path);
  }
  for (const path of Object.keys(edited)) {
    if (!Object.hasOwn(ordinary, path)) throw Error('额外文件，请处理后再保存 | ' + path);
  }
  return changed.sort();
}

export function patchSections(text) {
  return new Map(text.split(/(?=^--- a\/src\/)/m).filter(Boolean).map(part => {
    const header = /^--- a\/(src\/[^\r\n]+)\r?\n\+\+\+ b\/\1\r?\n/.exec(part);
    if (!header) throw Error('只支持对 src 下同名文件的修改');
    return [header[1], part];
  }));
}

export function project(root, ordinary, patch, {resolveConflicts = false} = {}) {
  writeSources(root, ordinary);
  const input = patch.toString('utf8').replaceAll('\r\n', '\n');
  if (!input) return [];
  const records = gitFiles(root, ['apply', '--numstat', '-z', '-'], input).stdout.toString().split('\0');
  for (const record of records.filter(Boolean)) {
    const path = record.split('\t')[2];
    if (!Object.hasOwn(ordinary, path)) throw Error('补丁路径已离开单人底本 | ' + path);
  }
  const args = ['apply', '--whitespace=nowarn', '-'];
  if (!resolveConflicts) {
    gitFiles(root, args, input);
    return [];
  }
  const applied = gitFiles(root, ['apply', '--reject', '--whitespace=nowarn', '-'], input, [0, 1]);
  if (!applied.status) return [];
  const rejected = Object.keys(readSources(root)).filter(path => path.endsWith('.rej'));
  if (!rejected.length) throw Error(applied.stderr.toString().trim());
  return rejected;
}
