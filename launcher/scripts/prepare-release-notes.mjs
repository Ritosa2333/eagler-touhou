#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const commitPattern = /^[a-f0-9]{40}$/;
const json = async path => JSON.parse(await readFile(path, 'utf8'));

function checkedRecord(record, label, requireVerification = true) {
  if (!record || !commitPattern.test(record.revision) ||
      ((requireVerification || record.verifiedAt != null) &&
        (typeof record.verifiedAt !== 'string' || !Number.isFinite(Date.parse(record.verifiedAt))))) {
    throw new Error(`${label}: expected a successful deployment record with full revision and verifiedAt`);
  }
  if (record.status !== undefined && record.status !== 'success') throw new Error(`${label}: deployment did not succeed`);
  return record;
}

function checkedManifest(manifest, record, label) {
  if (!manifest) return;
  const {schema, releaseId, ...identity} = manifest;
  if (schema !== 'eagler-touhou/release-manifest/1' || releaseId !== `sha256-${sha256(identity)}` ||
      !Array.isArray(manifest.files) || !manifest.sources) throw new Error(`${label}: invalid Release Manifest identity`);
  if (!record.releaseId || record.releaseId !== releaseId) throw new Error(`${label}: record and manifest releaseId differ`);
}

function inventoryDelta(previous, current) {
  const before = new Map(previous.map(file => [file.path, file]));
  const after = new Map(current.map(file => [file.path, file]));
  return [...new Set([...before.keys(), ...after.keys()])].sort().flatMap(path => {
    const a = before.get(path), b = after.get(path);
    if (a?.sha256 === b?.sha256 && a?.bytes === b?.bytes) return [];
    return [{path, change: !a ? 'added' : !b ? 'removed' : 'changed', before: a ?? null, after: b ?? null}];
  });
}

/** Read-only evidence for Codex/FeedLog. Deployment verification owns the input
 * records. This tool neither advances that state nor publishes a changelog. */
export function prepareReleaseNotes({repo, previous, current, previousManifest, currentManifest, paths = []}) {
  checkedRecord(previous, 'previous', false);
  checkedRecord(current, 'current');
  if (Date.parse(current.verifiedAt) < Date.parse(previous.verifiedAt)) throw new Error('Current verification predates previous success');
  if (current.previousRevision && current.previousRevision !== previous.revision) throw new Error('previousRevision does not match previous success');
  checkedManifest(previousManifest, previous, 'previous');
  checkedManifest(currentManifest, current, 'current');
  if (Boolean(previousManifest) !== Boolean(currentManifest)) throw new Error('Provide both Release Manifests');
  if (paths.some(path => typeof path !== 'string' || !/^[A-Za-z0-9_./-]+$/.test(path) || path.startsWith('/') || path.split('/').includes('..'))) {
    throw new Error('paths must be repository-relative literal paths');
  }
  const git = args => execFileSync('git', ['-C', repo, ...args], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  for (const record of [previous, current]) git(['cat-file', '-e', `${record.revision}^{commit}`]);
  try { git(['merge-base', '--is-ancestor', previous.revision, current.revision]); }
  catch { throw new Error('Previous success is not an available ancestor. Fetch full history or select the correct post-rollback baseline.'); }
  const range = `${previous.revision}..${current.revision}`;
  const scope = paths.map(path => `:(literal)${path}`);
  const commitIds = git(['rev-list', '--reverse', '--topo-order', range, '--', ...scope]).trim().split('\n').filter(Boolean);
  const commits = commitIds.map(revision => {
    const [subject, body] = git(['show', '-s', '--format=%s%x00%b', revision]).trimEnd().split('\0');
    const files = git(['diff-tree', '--root', '-m', '--no-commit-id', '--name-only', '-r', '-z', revision, '--', ...scope]).split('\0').filter(Boolean);
    return {revision, subject, body, files: [...new Set(files)]};
  });
  const sourcePaths = git(['diff', '--name-only', '-z', previous.revision, current.revision, '--', ...scope]).split('\0').filter(Boolean);
  const sources = currentManifest ? [...new Set([...Object.keys(previousManifest.sources), ...Object.keys(currentManifest.sources)])].sort()
    .flatMap(name => isDeepStrictEqual(previousManifest.sources[name], currentManifest.sources[name]) ? [] : [{name,
      before: previousManifest.sources[name] ?? null, after: currentManifest.sources[name] ?? null}]) : [];
  const warnings = [];
  if (previous.verifiedAt == null) warnings.push('Previous deployment verification time was not recorded. The baseline revision needs its original deployment evidence.');
  if (commits.length && !sourcePaths.length) warnings.push('The selected source tree has no net changes. Inspect reverted commits before describing a feature as released.');
  if (!currentManifest) warnings.push('No Release Manifests supplied. Git history is not evidence that every runtime/resource was deployed.');
  if (!paths.length) warnings.push('Git scope is the whole repository. Inspect changed publication files before describing player-visible changes.');
  if (previousManifest) {
    for (const [label, manifest] of [['previous', previousManifest], ['current', currentManifest]]) {
      const dirty = Object.entries(manifest.sources).filter(([, source]) => source.dirty).map(([name]) => name);
      if (dirty.length) warnings.push(`${label} contains dirty source identities: ${dirty.join(', ')}. Review recorded patch hashes and untracked inputs.`);
      const sourceRevisions = Object.values(manifest.sources).map(source => source.revision);
      const record = label === 'previous' ? previous : current;
      if (!sourceRevisions.includes(record.revision)) warnings.push(`${label} deployment revision differs from its manifest source revisions. Review overlay provenance in parameters.`);
    }
  }
  return {schema: 'eagler-touhou/release-notes-input/1', previous, current, range, paths, commits, sourcePaths,
    publicationFiles: currentManifest ? inventoryDelta(previousManifest.files, currentManifest.files) : null,
    sources, parameters: currentManifest ? {before: previousManifest.parameters, after: currentManifest.parameters} : null,
    warnings};
}

export function renderReleaseNotesInput(input) {
  return [
    '# 更新日志素材', '',
    `上次部署基线：\`${input.previous.revision}\` | ${input.previous.verifiedAt ?? '验收时间未记录'}`,
    `本次成功部署：\`${input.current.revision}\` | ${input.current.verifiedAt}`, '',
    '供 Codex 核对差异并整理 FeedLog 草稿。提交说明是线索，功能完成与上线范围需对照发布文件和验收结果。',
    '沿现有 FeedLog MCP 先查询对应草稿，读取后创建或更新。把玩家可见的变化改写成简短文字，公开发布由维护者确认。', '',
    '## 核对事项', '', ...input.warnings.map(item => `- ${item}`),
    ...(input.warnings.length ? [] : ['已提供前后发布清单，继续核对本次验收结果。']), '',
    `## 提交范围 | ${input.commits.length} 条`, '',
    ...input.commits.map(commit => `- \`${commit.revision.slice(0, 10)}\` ${commit.subject.replaceAll('\n', ' ')}`), '',
    '完整提交正文、路径、发布文件变化与补丁身份见同目录的 release-notes.json。', '',
  ].join('\n');
}

async function main() {
  const options = {}, paths = [];
  for (const argument of process.argv.slice(2)) {
    const match = /^--([a-z-]+)=(.+)$/.exec(argument);
    if (!match) throw new Error(`Invalid argument: ${argument}`);
    if (match[1] === 'path') paths.push(match[2]);
    else if (!['repo', 'previous', 'current', 'previous-manifest', 'current-manifest', 'output'].includes(match[1]) || options[match[1]]) throw new Error(`Invalid or repeated option: ${match[1]}`);
    else options[match[1]] = match[2];
  }
  for (const key of ['repo', 'current', 'output']) if (!options[key]) throw new Error(`Required: --${key}=...`);
  const current = await json(options.current);
  const input = prepareReleaseNotes({repo: resolve(options.repo), previous: options.previous ? await json(options.previous) : current.previous, current,
    previousManifest: options['previous-manifest'] ? await json(options['previous-manifest']) : null,
    currentManifest: options['current-manifest'] ? await json(options['current-manifest']) : null, paths});
  await mkdir(options.output, {recursive: true});
  await writeFile(resolve(options.output, 'release-notes.json'), `${JSON.stringify(input, null, 2)}\n`, {flag: 'wx'});
  await writeFile(resolve(options.output, 'release-notes.md'), renderReleaseNotesInput(input), {flag: 'wx'});
  console.log(JSON.stringify({range: input.range, commits: input.commits.length, warnings: input.warnings, output: resolve(options.output)}));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {console.error(error.message); process.exitCode = 1;});
}
