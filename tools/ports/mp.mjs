import {spawnSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync,
  rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {parseArgs} from 'node:util';
import {describeCoreInputs} from '../../ports/th128/tools/build-runtime.mjs';
import {changedFiles, gitFiles, hashes, multiplayer, normal, patchPath, project, readSources, sha,
  writeSources} from '../../ports/th128-mp/tools/coop-source.mjs';

const repo = realpathSync(resolve(import.meta.dirname, '../..'));
const usage = 'npm run mp -- edit|test|save th128 [--work <仓库外目录>]';
const fingerprint = files => sha(JSON.stringify(hashes(files)));

function outsideCheckout(path) {
  let parent = path;
  while (!existsSync(parent)) {
    if (parent === dirname(parent)) throw Error('找不到开发目录的上级目录');
    parent = dirname(parent);
  }
  const rel = relative(repo, realpathSync(parent));
  if (!(isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))) throw Error('请选择仓库外的开发目录');
}

function inputs() {
  const files = readSources(normal);
  if (!lstatSync(patchPath).isFile()) throw Error('补丁必须是普通文件');
  const patch = readFileSync(patchPath);
  return {files, patch, ordinary: fingerprint(files), overlay: sha(patch)};
}

function verify(stamp, current) {
  if (stamp.checkout !== repo) throw Error('该目录属于另一个仓库');
  const retry = '，已保留编辑。用 edit th128 --work <新目录> 展开新版，只迁入本次多人改动。';
  if (stamp.ordinary !== current.ordinary) throw Error('单人底本发生变化' + retry);
  if (stamp.overlay !== current.overlay) throw Error('多人补丁发生变化' + retry);
}

function reportConflicts(rejected) {
  if (!rejected.length) return;
  console.warn('请在新单人源码上处理这些多人差异，解决后移除对应的 .rej 文件');
  console.warn(rejected.join('\n'));
  process.exitCode = 1;
}

function open(work, current, marker) {
  if (existsSync(work) && readdirSync(work).length) {
    if (!existsSync(marker) || !lstatSync(marker).isFile()) throw Error('开发目录非空，拒绝覆盖 | ' + work);
    verify(JSON.parse(readFileSync(marker, 'utf8')), current);
    console.log('沿用已有编辑 | ' + join(work, 'src'));
    return reportConflicts(Object.keys(readSources(work)).filter(path => path.endsWith('.rej')));
  }
  mkdirSync(work, {recursive: true});
  const rejected = project(work, current.files, current.patch, {resolveConflicts: true});
  const saved = hashes(readSources(work));
  for (const path of rejected) {
    delete saved[path];
    delete saved[path.slice(0, -'.rej'.length)];
  }
  const stamp = {checkout: repo, ordinary: current.ordinary, overlay: current.overlay, saved};
  verify(stamp, inputs());
  writeFileSync(marker, JSON.stringify(stamp) + '\n', {flag: 'wx'});
  console.log('多人源码 | ' + join(work, 'src'));
  reportConflicts(rejected);
}

function sections(text) {
  return new Map(text.split(/(?=^--- a\/src\/)/m).filter(Boolean).map(part => {
    const header = /^--- a\/(src\/[^\r\n]+)\r?\n\+\+\+ b\/\1\r?\n/.exec(part);
    if (!header) throw Error('只支持对 src 下同名文件的修改');
    return [header[1], part];
  }));
}

function difference(tmp, current, edited, changed, stamp) {
  const {files: ordinary, patch} = current;
  const previous = sections(patch.toString('utf8'));
  const paths = changed.filter(path => !previous.has(path) || stamp.saved?.[path] !== sha(edited[path]));
  for (const path of previous.keys()) {
    if (!changed.includes(path)) previous.delete(path);
  }
  if (!paths.length) return Buffer.from([...previous.values()].join(''));
  for (const [key, source] of [['a', ordinary], ['b', edited]]) {
    writeSources(join(tmp, key), Object.fromEntries(paths.map(path => [path, source[path]])));
  }
  const {stdout} = gitFiles(tmp, ['diff', '--no-index', '--no-prefix', '--no-color', '--no-renames',
    '--no-ext-diff', '--no-textconv', '--diff-algorithm=myers', '--unified=3', '--inter-hunk-context=0',
    '--', 'a/src', 'b/src'], undefined, [1]);
  const body = stdout.toString('utf8').replace(/^(?:diff --git |index )[^\n]*\n/gm, '');
  for (const [path, part] of sections(body)) {
    previous.set(path, patch.includes('\r\n') ? part.replaceAll('\n', '\r\n') : part);
  }
  return Buffer.from([...previous.values()].join(''));
}

function save(work, marker, stamp, current, edited, changed) {
  const tmp = mkdtempSync(join(tmpdir(), 'th128-save-'));
  const lock = patchPath + '.lock';
  let acquired = false;
  try {
    const saved = hashes(edited);
    const patch = difference(tmp, current, edited, changed, stamp);
    const fresh = join(tmp, 'fresh');
    project(fresh, current.files, patch);
    const drift = changedFiles(edited, readSources(fresh));
    if (drift.length) throw Error('从补丁还原的文件不同 | ' + drift.join(', '));
    if (!patch.equals(current.patch)) {
      writeFileSync(lock, patch, {flag: 'wx'});
      acquired = true;
      verify(stamp, inputs());
      if (fingerprint(edited) !== fingerprint(readSources(work))) throw Error('保存期间源码发生变化，请重试');
      renameSync(lock, patchPath);
      acquired = false;
      writeFileSync(marker, JSON.stringify({...stamp, saved, overlay: sha(patch)}) + '\n');
    } else {
      verify(stamp, inputs());
    }
    console.log('逐字节还原通过 | ' + Object.keys(edited).length + ' 个文件 | ' + changed.length + ' 个多人差异文件');
  } finally {
    if (acquired) rmSync(lock);
    rmSync(tmp, {recursive: true, force: true});
  }
}

function main() {
  const {positionals, values} = parseArgs({allowPositionals: true, options: {work: {type: 'string'}}});
  const [command, game] = positionals;
  if (positionals.length !== 2 || game !== 'th128' || !['edit', 'test', 'save'].includes(command)) throw Error(usage);
  const work = resolve(values.work ?? join(dirname(repo), basename(repo) + '-mp', 'th128-mp'));
  outsideCheckout(work);
  const marker = join(work, '.mp.json');
  const current = inputs();
  if (command === 'edit') return open(work, current, marker);
  if (!existsSync(marker) || !lstatSync(marker).isFile()) throw Error('请先执行 npm run mp -- edit th128');
  const stamp = JSON.parse(readFileSync(marker, 'utf8'));
  verify(stamp, current);
  const edited = readSources(work);
  const changed = changedFiles(current.files, edited);
  const {translationUnits, sourceFiles} = describeCoreInputs();
  for (const path of changed) {
    if (!Object.hasOwn(sourceFiles, path) || (path.endsWith('.cpp') && !translationUnits.includes(path))) {
      throw Error('文件未参与多人核心构建 | ' + path);
    }
  }
  if (command === 'save') return save(work, marker, stamp, current, edited, changed);
  const result = spawnSync(process.execPath, ['--test', join(multiplayer, 'tests/native-overlay.test.mjs')],
    {cwd: repo, env: {...process.env, TH128_MP_EDIT: work}, stdio: 'inherit', windowsHide: true});
  if (result.error) throw result.error;
  verify(stamp, inputs());
  if (fingerprint(edited) !== fingerprint(readSources(work))) throw Error('测试期间源码发生变化，请重试');
  process.exitCode = result.status ?? 1;
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
