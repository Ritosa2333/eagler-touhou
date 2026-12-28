import {isolateGitFixture} from '../../tools/testing/git-fixture.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {prepareReleaseNotes, renderReleaseNotesInput} from '../scripts/prepare-release-notes.mjs';

test('successful deployment range is independent of HEAD, scope excludes unshipped game changes, CLI leaves records untouched', async t => {
  t.after(isolateGitFixture());
  const root = await mkdtemp(join(tmpdir(), 'eagler-release-notes-'));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8'}).trim();
  const record = revision => ({revision, verifiedAt: '2026-11-30T01:00:00Z'});
  const commit = async (path, text, title) => {
    await writeFile(join(root, path), text);
    git('add', '.'); git('commit', '-qm', title);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q'); git('config', 'user.name', 'Release test'); git('config', 'user.email', 'release@example.org');
    await mkdir(join(root, 'launcher')); await mkdir(join(root, 'ports'));
    const a = await commit('launcher/ui.txt', 'before', '旧版');
    await commit('ports/game.txt', 'not deployed', '未上线的游戏');
    const b = await commit('launcher/ui.txt', 'after', '修复返回路径');
    await commit('launcher/ui.txt', 'next work', '尚未部署');
    const previous = record(a), current = {...record(b), previousRevision: a};
    const options = {repo: root, previous, current, paths: ['launcher']};
    const result = prepareReleaseNotes(options);
    assert.equal(result.commits.length, 1);
    assert.equal(result.commits[0].subject, '修复返回路径');
    assert.deepEqual(result.sourcePaths, ['launcher/ui.txt']);
    assert.match(renderReleaseNotesInput(result), /FeedLog 草稿/);
    assert.match(result.warnings.join('\n'), /No Release Manifests/);

    await writeFile(join(root, 'previous.json'), JSON.stringify(previous));
    await writeFile(join(root, 'current.json'), JSON.stringify(current));
    const cli = new URL('../scripts/prepare-release-notes.mjs', import.meta.url);
    const args = [fileURLToPath(cli), `--repo=${root}`, `--previous=${root}/previous.json`, `--current=${root}/current.json`, '--path=launcher', `--output=${root}/notes`];
    execFileSync(process.execPath, args);
    assert.deepEqual(JSON.parse(await readFile(join(root, 'notes/release-notes.json'), 'utf8')), result);
    assert.equal(await readFile(join(root, 'current.json'), 'utf8'), JSON.stringify(current));
    assert.throws(() => execFileSync(process.execPath, args, {stdio: 'pipe'}), /Command failed/);
    await writeFile(join(root, 'current.json'), JSON.stringify({...current, previous}));
    execFileSync(process.execPath, args.filter(arg => !arg.startsWith('--previous=')).map(arg => arg.startsWith('--output=') ? `--output=${root}/embedded-notes` : arg));
    assert.equal(JSON.parse(await readFile(join(root, 'embedded-notes/release-notes.json'), 'utf8')).previous.revision, a);

    assert.throws(() => prepareReleaseNotes({...options, current: {...current, status: 'failed'}}), /did not succeed/);
    assert.throws(() => prepareReleaseNotes({...options, current: {...current, verifiedAt: null}}), /verifiedAt/);
    assert.match(prepareReleaseNotes({...options, previous: {...previous, verifiedAt: null}}).warnings.join('\n'), /time was not recorded/);
    assert.throws(() => prepareReleaseNotes({...options, current: {...current, previousRevision: b}}), /does not match/);
    assert.throws(() => prepareReleaseNotes({...options, previous: record(b), current: record(a)}), /ancestor/);
    assert.throws(() => prepareReleaseNotes({...options, paths: ['../private']}), /repository-relative/);
    assert.equal(prepareReleaseNotes({...options, current: record(a)}).commits.length, 0);
  } finally {await rm(root, {recursive: true, force: true});}
});

test('same commit may ship different patches: publication delta and dirty provenance remain visible', async t => {
  t.after(isolateGitFixture());
  const root = await mkdtemp(join(tmpdir(), 'eagler-release-notes-patches-'));
  try {
    execFileSync('git', ['-C', root, 'init', '-q']);
    execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-qm', '基线']);
    const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
    const manifest = patch => {
      const identity = {profile: 'test', sources: {launcher: {revision, dirty: true, sha256: patch}}, parameters: {patch},
        files: [{path: 'assets/ui.js', bytes: 1, sha256: patch.repeat(64)}]};
      return {schema: 'eagler-touhou/release-manifest/1', releaseId: `sha256-${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}`, ...identity};
    };
    const previousManifest = manifest('a'), currentManifest = manifest('b');
    const record = value => ({revision, releaseId: value.releaseId, verifiedAt: '2026-11-30T01:00:00Z'});
    const options = {repo: root, previous: record(previousManifest), current: record(currentManifest), previousManifest, currentManifest};
    const result = prepareReleaseNotes(options);
    assert.equal(result.commits.length, 0);
    assert.equal(result.publicationFiles[0].change, 'changed');
    assert.equal(result.sources.length, 1);
    assert.match(result.warnings.join('\n'), /dirty source/);
    assert.deepEqual(result.parameters.after, {patch: 'b'});
    assert.throws(() => prepareReleaseNotes({...options, current: {...options.current, releaseId: previousManifest.releaseId}}), /releaseId differ/);
    assert.throws(() => prepareReleaseNotes({...options, currentManifest: {...currentManifest, parameters: {patch: 'tampered'}}}), /identity/);
  } finally {await rm(root, {recursive: true, force: true});}
});
