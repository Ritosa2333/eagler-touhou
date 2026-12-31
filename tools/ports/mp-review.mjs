import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {changedFiles, patchSections, project, readSources} from '../../ports/th128-mp/tools/coop-source.mjs';

function git(cwd, args, input) {
  return execFileSync('git', args, {cwd, input, windowsHide: true, maxBuffer: 64 * 1024 * 1024});
}

function tree(cwd, ref, dir) {
  const records = git(cwd, ['ls-tree', '-rz', ref, '--', dir]).toString().split('\0');
  const files = new Map();
  for (const entry of records.filter(Boolean)) {
    const tab = entry.indexOf('\t');
    const [mode, type, oid] = entry.slice(0, tab).split(' ');
    files.set(entry.slice(tab + dir.length + 2), {mode, type, oid});
  }
  return files;
}

function blobs(cwd, files) {
  if (!files.size) return {};
  const ids = [...files.values()].map(file => file.oid);
  const bytes = git(cwd, ['cat-file', '--batch'], ids.join('\n') + '\n');
  let start = 0;
  const contents = {};
  for (const [path, file] of files) {
    const end = bytes.indexOf(10, start);
    const [oid, kind, size] = bytes.toString('ascii', start, end).split(' ');
    if (oid !== file.oid || kind !== 'blob' || !/^100(644|755)$/.test(file.mode)) {
      throw Error('无法读取普通文件 | ' + path);
    }
    contents[path] = bytes.subarray(end + 1, end + 1 + Number(size));
    start = end + 2 + Number(size);
  }
  return contents;
}

function lineEvidence(path, old, current, multiplayer) {
  const lines = bytes => bytes.toString('utf8').split('\n').map(line => line.trim());
  const past = old ? lines(old) : [], fresh = lines(current);
  const final = new Set(lines(multiplayer)), now = new Set(fresh), before = new Set(past);
  const code = line => /[a-zA-Z0-9_]/.test(line);
  const kept = past.findIndex(line => code(line) && !now.has(line) && final.has(line));
  if (kept >= 0) return ['多人仍有旧单人行', path, '单人修改前 L' + (kept + 1)];
  const missing = fresh.findIndex(line => code(line) && !before.has(line) && !final.has(line));
  if (missing >= 0) return ['单人新增行与多人不同', path, '单人修改后 L' + (missing + 1)];
  return ['多人补丁仍改此文件', path];
}

function inScope(pair, path) {
  return !pair.paths || pair.paths.some(dir => path === dir || path.startsWith(dir + '/'));
}

function overlay(cwd, pair, base, from, before, after, changes, patchChanged) {
  const paths = changes.filter(path => path.startsWith('src/'));
  const prior = blobs(cwd, new Map(paths.filter(path => before.has(path)).map(path => [path, before.get(path)])));
  const ordinary = blobs(cwd, new Map([...after].filter(([path]) => path.startsWith('src/'))));
  const patchPath = pair.multiplayer + '/' + pair.patch;
  const patch = git(cwd, ['cat-file', 'blob', from + ':' + patchPath]);
  const stage = mkdtempSync(join(tmpdir(), 'mp-review-'));
  try {
    project(stage, ordinary, patch);
    const final = readSources(stage);
    const overridden = new Set(changedFiles(ordinary, final));
    const rows = [];
    for (const path of paths) {
      if (!ordinary[path]) rows.push(['单人已删除，检查多人引用', path]);
      else if (!overridden.has(path)) rows.push(['源码直接沿用', path]);
      else if (prior[path]?.equals(final[path])) rows.push(['与旧单人全文相同', path]);
      else rows.push(lineEvidence(path, prior[path], ordinary[path], final[path]));
    }
    if (patchChanged) {
      const old = git(cwd, ['ls-tree', '-z', base, '--', patchPath]).length
        ? patchSections(git(cwd, ['cat-file', 'blob', base + ':' + patchPath]).toString()) : new Map();
      const next = patchSections(patch.toString());
      for (const path of new Set([...old.keys(), ...next.keys()])) {
        if (paths.includes(path) || !inScope(pair, path) || old.get(path) === next.get(path)) continue;
        rows.push([overridden.has(path) ? '单人未动，补丁段已变' : '撤去补丁，直接沿用', path]);
      }
    }
    return rows;
  } finally {
    rmSync(stage, {recursive: true, force: true});
  }
}

function compare(cwd, pair, {base, from, includePatchChanges}, touched) {
  const changes = [...touched].filter(path => path.startsWith(pair.normal + '/'))
    .map(path => path.slice(pair.normal.length + 1)).filter(path => inScope(pair, path));
  const patchChanged = includePatchChanges && pair.patch && touched.has(pair.multiplayer + '/' + pair.patch);
  if (!changes.length && !patchChanged) return [];
  const before = tree(cwd, base, pair.normal), after = tree(cwd, from, pair.normal);
  const mp = tree(cwd, from, pair.multiplayer);
  const rows = [];
  if (pair.patch && (patchChanged || changes.some(path => path.startsWith('src/')))) {
    try {
      rows.push(...overlay(cwd, pair, base, from, before, after, changes, patchChanged));
    } catch (error) {
      throw Error(pair.multiplayer + ' | 请先检查展开结果 | npm run mp -- edit ' +
        pair.normal.split('/').at(-1) + '\n' + error.message);
    }
  }
  for (const path of changes) {
    if (pair.patch && path.startsWith('src/')) continue;
    const target = mp.get(path), incoming = after.get(path);
    let status;
    if (!incoming) status = '单人已删除，检查多人引用';
    else if (!target) status = '多人无同名文件，查调用方';
    else if (target.mode !== incoming.mode || target.type !== 'blob') status = '检查文件类型和权限';
    else if (target.oid === incoming.oid) status = '同名文件内容相同';
    else if (target.oid === before.get(path)?.oid) status = '与旧单人全文相同';
    else if (touched.has(pair.multiplayer + '/' + path)) status = '两边都改过，内容仍不同';
    else status = '多人文件未改';
    rows.push([status, path]);
  }
  return rows;
}

export function review(cwd, pairs, range) {
  const {base, from} = range;
  const roots = Object.values(pairs).flatMap(pair => [pair.normal, pair.multiplayer]);
  const touched = new Set(git(cwd, ['diff', '--no-renames', '--name-only', '-z', base, from, '--', ...roots])
    .toString().split('\0').filter(Boolean));
  const lines = [], details = [];
  for (const [game, pair] of Object.entries(pairs)) {
    const rows = compare(cwd, pair, range, touched);
    if (!rows.length) continue;
    const counts = new Map();
    for (const [status] of rows) counts.set(status, (counts.get(status) ?? 0) + 1);
    lines.push(game + ' | ' + pair.normal + ' → ' + pair.multiplayer);
    lines.push('  ' + [...counts].map(([status, count]) => status + ' ' + count).join(' | '));
    for (const row of rows) details.push([game, ...row]);
  }
  const commits = base.slice(0, 10) + '..' + from.slice(0, 10);
  if (!lines.length) return '多人审查 | ' + commits + ' | 所选范围没有需要列出的文件';
  const priority = ([, status, , line]) => line || status === '与旧单人全文相同' ? 0 : 1;
  details.sort((a, b) => priority(a) - priority(b));
  return ['多人审查 | ' + commits, '先检查旧单人行和不同文件，再核对实际调用、编译目标和行为。文件相同也可能走不同分支。',
    ...lines, ...details.map(row => '  ' + row.join(' | ').replace(/[\r\n\t]/g, ' '))].join('\n');
}
