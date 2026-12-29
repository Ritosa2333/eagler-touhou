import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  assertIndexWriteAllowed,
  checkDocumentLinks,
  documentAnchors,
  isDocumentationPath,
  renderDocumentIndex,
  documentCategory,
  documentPlacementIssue,
} from './check.mjs';

test('license inventory includes license directories and excludes notice code and generated HTML', () => {
  for (const path of ['ports/th04/src/licenses/DOSBox-X.COPYING', 'ports/th09/web/licenses/FreeType.txt', 'ports/th09/web/cpp/licenses/th08-reference-MIT.txt',
    'ports/th09/web/reference/MIT-TH08-codec.txt', 'ports/th06/src/thirdparty/STB_LICENSE']) {
    assert.equal(isDocumentationPath(path), true, path);
    assert.equal(documentCategory(path), '许可证与声明', path);
  }
  for (const path of ['launcher/tests/test-site-notice.mjs', 'launcher/tests/react-main/site-notice.checks.tsx',
    'launcher/public/content/FIRST_USE_NOTICE.html']) {
    assert.equal(isDocumentationPath(path), false, path);
  }
});

test('authored player links resolve at the published site root and still reject missing pages', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'eagler-doc-content-'));
  try {
    mkdirSync(resolve(root, 'launcher/public'), { recursive: true });
    writeFileSync(resolve(root, 'launcher/public/faq.html'), '<h1 id="help">Help</h1>');
    assert.equal(isDocumentationPath('docs/play/about.html'), true);
    assert.deepEqual(checkDocumentLinks({ docPath: 'docs/play/first-use.md',
      content: '[帮助](faq.html#help)', root }), []);
    assert.equal(checkDocumentLinks({ docPath: 'docs/play/first-use.md',
      content: '[丢失页面](missing.html)', root }).length, 1);
    assert.equal(checkDocumentLinks({ docPath: 'docs/example.md', content: '[错误相对路径](faq.html)', root }).length, 1);
    const content = '<a href="/faq.html#help">FAQ</a><img src="/missing.webp">';
    const issues = checkDocumentLinks({ docPath: 'docs/play/about.html', content, root });
    assert.equal(issues.length, 1);
    assert.match(issues[0], /missing.webp/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('authored player links resolve declared React Router pages while missing routes still fail', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'eagler-react-router-docs-'));
  try {
    mkdirSync(resolve(root, 'launcher/app'), { recursive: true });
    writeFileSync(resolve(root, 'launcher/app/routes.ts'), [
      "import { route } from '@react-router/dev/routes';",
      "export default [route('faq.html', 'routes/help.tsx')];",
    ].join('\n'));

    assert.deepEqual(checkDocumentLinks({ docPath: 'docs/play/faq.md',
      content: '[常见问题](faq.html)', root }), []);
    assert.equal(checkDocumentLinks({ docPath: 'docs/play/faq.md',
      content: '[不存在的路由](missing.html)', root }).length, 1);
    assert.equal(checkDocumentLinks({ docPath: 'docs/example.md',
      content: '[FAQ](faq.html)', root }).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('index writes require every document to be readable from the worktree or Git index', () => {
  assert.doesNotThrow(() => assertIndexWriteAllowed([
    {path: 'README.md', content: '# Workspace'},
    {path: 'docs/dev/guide.md', content: '# Indexed title'},
  ]));
  assert.throws(() => assertIndexWriteAllowed([
    {path: 'README.md', content: '# Workspace'},
    {path: 'docs/dev/guide.md', content: null},
  ]), /docs\/dev\/guide\.md/);
});

test('archive directories identify historical records without hiding license notices', () => {
  const path = 'ports/th13/archive/th13-dialogue-filter-20261105/README.md';
  assert.equal(documentCategory(path), '历史记录');
  assert.equal(documentCategory('native/archive/web-only/docs/site-content.md'), '历史记录');
  assert.equal(documentCategory('native/archive/web-only/LICENSE.txt'), '许可证与声明');
  assert.equal(documentCategory('docs/dev/archive-format.md'), '开发指南');
});

test('license notices are indexed while numeric dumps are excluded', () => {
  for (const path of [
    'common/include/eagler/thprac/THPRAC-LICENSE.txt',
    'launcher/public/assets/fonts/OFL-Unifont.txt',
    'ports/th11-mp/THIRD-PARTY-NOTICES.txt',
  ]) {
    assert.equal(isDocumentationPath(path), true, path);
    assert.equal(documentCategory(path), '许可证与声明', path);
  }
  assert.equal(isDocumentationPath('ports/th20/scripts/recovered/anm/e00a0.anm.txt'), false);
  assert.equal(isDocumentationPath('data/2024.01.txt'), false);
});

test('broken relative Markdown and HTML links fail while sparse-indexed source links pass', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'docs-check-'));
  try {
    mkdirSync(resolve(root, 'docs'), { recursive: true });
    const broken = checkDocumentLinks({
      docPath: 'docs/page.md',
      content: '[missing](missing.md)\n<a href="absent.html">broken</a>\n<img src="absent.png">',
      root,
    });
    assert.equal(broken.length, 3);

    const sparseSource = checkDocumentLinks({
      docPath: 'docs/page.md',
      content: '[source](../ports/th06/source/game.cpp)',
      root,
      knownPaths: new Set(['ports/th06/source/game.cpp']),
    });
    assert.deepEqual(sparseSource, []);

    writeFileSync(resolve(root, 'docs/target.md'), '# Existing section\n');
    const badAnchor = checkDocumentLinks({
      docPath: 'docs/page.md',
      content: '[section](target.md#missing-section)',
      root,
    });
    assert.ok(badAnchor.some(issue => issue.includes('没有锚点 #missing-section')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('heading anchors use rendered slugs', () => {
  assert.ok(documentAnchors('# BUILD-01：Sources and build\n\n```md\n## fake-anchor\n```\n').has('build-01sources-and-build'));
  assert.ok(!documentAnchors('# Real heading\n\n```md\n## fake-anchor\n```\n').has('fake-anchor'));
  assert.ok(documentAnchors('= Guide\n\n== Runtime Setup\n', '.adoc').has('runtime-setup'));
});

test('links to repository documents on main track moves but pinned history stays independent', () => {
  const repo = 'https://github.com/Ritosa2333/eagler-touhou/blob';
  const issues = checkDocumentLinks({
    docPath: 'docs/play/about.html',
    content: [
      `<a href="${repo}/main/docs/README.md#usage">Guide</a>`,
      `<a href="${repo}/main/docs/obsolete.md">Outdated</a>`,
      `<a href="${repo}/25341aa6d8/docs/obsolete.md">Historical</a>`,
    ].join('\n'),
    knownPaths: new Set(['docs/README.md']),
    readIndexedFile: () => '# Usage',
    root: tmpdir(),
  });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /about.html:2 .*obsolete.md/);
});

test('document inventory leads with current topics and keeps legal and historical sources searchable', () => {
  const paths = ['docs/dev/index.md', 'docs/design/netplay.md', 'docs/play/about.html', 'docs/games.md',
    'docs/migration.md', 'ports/th09/web/reference/MIT-TH08-codec.txt', 'archive/note.md', 'docs/README.md'];
  const index = renderDocumentIndex(paths.map(path => ({ path, title: 'Page', category: documentCategory(path) })));
  for (const path of paths) assert.ok(index.includes(`[${path}]`), path);
  assert.ok(index.indexOf('[docs/README.md]') < index.indexOf('[docs/games.md]'));
  assert.ok(index.indexOf('[docs/design/netplay.md]') < index.indexOf('[docs/games.md]'));
  assert.ok(index.indexOf('[docs/games.md]') < index.indexOf('<details>'));
  assert.ok(index.indexOf('<summary>历史记录') < index.indexOf('[archive/note.md]'));
  const broken = checkDocumentLinks({ docPath: 'docs/INDEX.md', content: index,
    knownPaths: new Set(paths.filter(path => path !== 'archive/note.md')) });
  assert.equal(broken.length, 1);
  assert.match(broken[0], /archive\/note\.md/);
});

test('project documentation belongs with its topic except for original material and distribution files', () => {
  for (const path of [
    'launcher/docs/DEVELOPMENT.md', 'common/README.md', 'services/relay/docs/protocol.md',
    'tools/ports/README.md', 'native/docs/platforms.md', 'tests/runtime/devices/README.md',
    'ports/th11-mp/ADAPTATION.md', 'ports/th09/README.md', 'ports/th12/src/audio/README.md',
    'ports/th06/docs/DEVELOPMENT.md', 'ports/th13/docs/plans/display.md', 'ports/README.md',
  ]) {
    const issue = documentPlacementIssue(path);
    assert.ok(issue.includes(path), path);
    assert.match(issue, /docs\//);
  }
  for (const path of [
    'launcher/README.md', 'launcher/THIRD_PARTY.md', 'native/assets/fonts/README.md',
    'docs/dev/build.md', 'docs/games.md', 'ports/th01/README-UPSTREAM.md',
    'ports/th12/portable/sdl/LICENSES.md', 'ports/th12/third_party/stb_vorbis/README.md',
    'ports/th128/tools/standalone/README.md', 'ports/th07/vendored/README.md', 'ports/th09/web/reference/MIT-TH08-codec.txt',
    'ports/th13/archive/th13-dialogue-filter-20261105/README.md', 'ports/th09/payload/README.md',
  ]) {
    assert.equal(documentPlacementIssue(path), null, path);
  }
});

test('published docs and repository docs check distinct roots even with sparse files', () => {
  const knownPaths = new Set(['docs/dev/usage.md', 'launcher/public/assets/donation.webp']);
  const content = '[valid](/assets/donation.webp) [missing](/assets/Donation.webp)';
  const issues = checkDocumentLinks({ docPath: 'docs/play/terms.md', content, knownPaths });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /Donation.webp/);
  assert.deepEqual(checkDocumentLinks({
    docPath: 'README.md',
    content: '[dir](docs/dev/) [guide](/docs/dev/usage.md)',
    knownPaths,
  }), []);
});
