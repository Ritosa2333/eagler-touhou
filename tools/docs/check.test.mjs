import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  assertIndexWriteAllowed,
  checkDocumentLinks,
  documentAnchors,
  extractRequiredBehaviorContracts,
  isDocumentationPath,
  renderDocumentIndex,
  runChecks,
  validateChecklistContractMap,
  documentCategory,
  validateDocumentIndex,
} from './check.mjs';

const checklist = JSON.parse(readFileSync(new URL('../../docs/adaptation/checklist.json', import.meta.url), 'utf8'));
const capabilitySource = readFileSync(new URL('../../launcher/src/contracts/adapter-capabilities.mts', import.meta.url), 'utf8');
const requiredContracts = extractRequiredBehaviorContracts(capabilitySource);

test('source owners share guides, with distinct entry documents for separate builds', t => {
  const root = mkdtempSync(resolve(tmpdir(), 'port-docs-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  execFileSync('git', ['init', '--quiet', root]);
  const write = (path, content) => {
    mkdirSync(resolve(root, path, '..'), {recursive: true});
    writeFileSync(resolve(root, path), content);
  };
  write('docs/history/INDEX.md', '# History\n');
  write('launcher/src/contracts/adapter-capabilities.mts', capabilitySource);
  write('docs/adaptation/checklist.json', JSON.stringify(checklist));
  for (const {id, file} of checklist.sections) {
    write('docs/adaptation/' + file, checklist.checks.filter(check => check.section === id)
      .map(check => '## ' + check.id).join('\n'));
  }
  const sourceBuild = {kind: 'node'};
  write('tools/ports/workspace.json', JSON.stringify({repositories: {
    th05: 'ports/th05', th05mp: 'ports/th05-mp', th06: 'ports/th06', th14: 'ports/th14',
  }}));
  write('tools/ports/runtime-builds.json', JSON.stringify({games: {
    th05: {workspaceRepository: 'th05', sourceBuild, variants: {normal: {}, multiplayer: {workspaceRepository: 'th05mp'}}},
    th06: {workspaceRepository: 'th06', sourceBuild, variants: {normal: {}, multiplayer: {sameSourceAs: 'normal'}}},
    th14: {workspaceRepository: 'th14', builder: 'prebuilt', variants: {normal: {}}},
  }}));
  for (const owner of ['th05', 'th05-mp', 'th06']) write('ports/' + owner + '/README.md', '# ' + owner + '\n');
  const result = runChecks({root, writeIndex: true});
  assert.deepEqual(result.issues, []);
  assert.equal(result.portCount, 3);
  rmSync(resolve(root, 'ports/th05-mp/README.md'));
  write('docs/adaptation/build.md', '# Build\n');
  const {issues} = runChecks({root});
  assert.ok(issues.some(issue => issue.includes('ports/th05-mp/README.md')));
  assert.ok(issues.some(issue => issue.includes('BUILD-01')));
});

test('license inventory includes license directories and excludes notice code and generated HTML', () => {
  for (const path of ['ports/th09/web/licenses/FreeType.txt', 'ports/th09/web/cpp/licenses/th08-reference-MIT.txt',
    'ports/th09/web/reference/MIT-TH08-codec.txt', 'ports/th06/src/thirdparty/STB_LICENSE']) {
    assert.equal(isDocumentationPath(path), true, path);
  }
  for (const path of ['launcher/tests/test-site-notice.mjs', 'launcher/tests/react-main/site-notice.checks.tsx',
    'launcher/public/content/FIRST_USE_NOTICE.html']) {
    assert.equal(isDocumentationPath(path), false, path);
  }
});

test('new mapped behavior extends the checklist without changing a checker count', () => {
  const contract = 'REQUIRED_INPUT_BEHAVIORS/new-input-behavior';
  const expanded = { ...checklist, checks: [...checklist.checks, { id: 'INPUT-NEW', contract }] };
  assert.deepEqual(validateChecklistContractMap(expanded, new Set([...requiredContracts, contract])), []);
  const omittedBuildStep = { ...checklist, checks: checklist.checks.filter(check => check.id !== 'BUILD-01') };
  assert.ok(validateChecklistContractMap(omittedBuildStep, requiredContracts).some(issue => issue.includes('BUILD-01')));
});

test('authored player links resolve at the published site root and still reject missing pages', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'eagler-doc-content-'));
  try {
    mkdirSync(resolve(root, 'launcher/public'), { recursive: true });
    writeFileSync(resolve(root, 'launcher/public/faq.html'), '<h1 id="help">Help</h1>');
    assert.deepEqual(checkDocumentLinks({ docPath: 'launcher/content/FIRST_USE_NOTICE.md',
      content: '[帮助](faq.html#help)', root }), []);
    assert.equal(checkDocumentLinks({ docPath: 'launcher/content/FIRST_USE_NOTICE.md',
      content: '[丢失页面](missing.html)', root }).length, 1);
    assert.equal(checkDocumentLinks({ docPath: 'docs/example.md', content: '[错误相对路径](faq.html)', root }).length, 1);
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

    assert.deepEqual(checkDocumentLinks({ docPath: 'launcher/NOTICE.txt',
      content: '[常见问题](faq.html)', root }), []);
    assert.equal(checkDocumentLinks({ docPath: 'launcher/NOTICE.txt',
      content: '[不存在的路由](missing.html)', root }).length, 1);
    assert.equal(checkDocumentLinks({ docPath: 'docs/example.md',
      content: '[FAQ](faq.html)', root }).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('essential behaviors apply across builds, cooperative checks stay scoped to cooperation', () => {
  const byId = new Map(checklist.checks.map(check => [check.id, check]));
  for (const id of ['RUNTIME-06', 'DISPLAY-02']) {
    assert.ok(byId.has(id));
    assert.equal(byId.get(id).profile, undefined);
  }
  for (const check of checklist.checks.filter(check => check.id.startsWith('MP-RULE-'))) {
    assert.equal(check.profile, 'multiplayer-cooperative', check.id);
  }
});

test('a newly declared required behavior must be mapped by the checklist', () => {
  const extendedSource = `${capabilitySource}\nexport const REQUIRED_NEW_BEHAVIORS = Object.freeze([{ id: "new-required-contract", summary: "new rule" }]);\n`;
  const extendedContracts = extractRequiredBehaviorContracts(extendedSource);
  assert.ok(extendedContracts.has('REQUIRED_NEW_BEHAVIORS/new-required-contract'));
  assert.ok(validateChecklistContractMap(checklist, extendedContracts).some(issue => issue.includes('缺少能力契约：REQUIRED_NEW_BEHAVIORS/new-required-contract')));
});

test('behavior ID extraction ignores commented source examples', () => {
  const contracts = extractRequiredBehaviorContracts('export const REQUIRED_SAMPLE_BEHAVIORS = Object.freeze([{ id: "real" }, /* { id: "commented" } */]);');
  assert.deepEqual([...contracts], ['REQUIRED_SAMPLE_BEHAVIORS/real']);
});

test('index writes require every document to be readable from the worktree or Git index', () => {
  assert.doesNotThrow(() => assertIndexWriteAllowed([
    {path: 'README.md', content: '# Workspace'},
    {path: 'ports/th09/README.md', content: '# Indexed title'},
  ]));
  assert.throws(() => assertIndexWriteAllowed([
    {path: 'README.md', content: '# Workspace'},
    {path: 'ports/th09/README.md', content: null, unreadable: true},
  ]), /ports\/th09\/README\.md/);
});

test('archive directories identify historical records without hiding license notices', () => {
  const path = 'ports/th13/archive/th13-dialogue-filter-20261105/README.md';
  assert.equal(documentCategory(path), '历史记录');
  assert.equal(documentCategory('native/archive/web-only/docs/site-content.md'), '历史记录');
  assert.equal(documentCategory('native/archive/web-only/LICENSE.txt'), '许可证与声明');
  assert.equal(documentCategory('ports/th13/docs/archive-format.md'), '作品源码文档');
});

test('the index rejects an archived report listed as current documentation', () => {
  const path = 'native/archive/performance-20261128/report.md';
  const stale = renderDocumentIndex([{path, title: '性能验收', category: '其他说明'}]);
  const issues = validateDocumentIndex(stale, new Set([path]));
  assert.ok(issues.some(issue => issue.includes(path)));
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

test('document index lists every registry entry and heading anchors use rendered slugs', () => {
  const documents = [
    { path: 'docs/INDEX.md', title: '文档总表', category: '文档总表' },
    { path: 'ports/th06/README.md', title: 'TH06 入口', category: '作品入口' },
  ];
  const content = renderDocumentIndex(documents);
  assert.deepEqual(validateDocumentIndex(content, new Set(documents.map(document => document.path))), []);
  assert.ok(documentAnchors('# BUILD-01：Sources and build\n\n```md\n## fake-anchor\n```\n').has('build-01sources-and-build'));
  assert.ok(!documentAnchors('# Real heading\n\n```md\n## fake-anchor\n```\n').has('fake-anchor'));
  assert.ok(documentAnchors('= Guide\n\n== Runtime Setup\n', '.adoc').has('runtime-setup'));
});
