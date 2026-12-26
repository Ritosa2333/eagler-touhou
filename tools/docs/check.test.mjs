import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { adaptationMarkdown, MANUAL_EVIDENCE, notApplicable, portDefinitions, preserveManualEvidence } from './new-adaptation.mjs';
import {
  assertIndexWriteAllowed,
  checkDocumentLinks,
  documentAnchors,
  extractRequiredBehaviorContracts,
  isDocumentationPath,
  renderDocumentIndex,
  validateAdaptationMarkdown,
  validateChecklistContractMap,
  documentCategory,
  validateDocumentIndex,
} from './check.mjs';

const checklist = JSON.parse(readFileSync(new URL('../../docs/adaptation/checklist.json', import.meta.url), 'utf8'));
const capabilitySource = readFileSync(new URL('../../launcher/src/contracts/adapter-capabilities.mts', import.meta.url), 'utf8');
const requiredContracts = extractRequiredBehaviorContracts(capabilitySource);
const port = portDefinitions().find(item => item.game === 'th06');

test('TH05 source adaptation records cover both Runtime variants', () => {
  const ports = portDefinitions();
  assert.deepEqual(ports.filter(item => item.game === 'th05').map(({directory,variants}) => [directory,variants]),
    [['ports/th05',['normal']],['ports/th05-mp',['multiplayer']]]);
  assert.ok(ports.some(item => item.game === 'th06'));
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

function rowWithStatus(markdown, id, variantColumn, status, note) {
  const lines = markdown.split('\n');
  const index = lines.findIndex(line => line.startsWith(`| ${id} |`));
  assert.notEqual(index, -1, `row ${id} exists`);
  const cells = lines[index].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
  cells[variantColumn + 2] = status;
  if (note !== undefined) cells[cells.length - 1] = note;
  lines[index] = `| ${cells.join(' | ')} |`;
  return lines.join('\n');
}

test('generated adaptation table covers all 117 IDs and matches recipe columns', () => {
  const markdown = adaptationMarkdown(port);
  assert.deepEqual(validateAdaptationMarkdown(markdown, { port, checklist }), []);
});

for (const newline of ['\n', '\r\n']) test(`status refresh follows the existing ${newline === '\n' ? 'LF' : 'CRLF'} prefix and preserves manual evidence exactly`, () => {
  const manual = `${MANUAL_EVIDENCE}\r\n\r\n## 运行验收记录\n保留原始字节\r\n`;
  const existingPrefix = ['# 旧表', '旧内容', ''].join(newline);
  const generated = `# 新表\n\n自动检查内容\n\n${MANUAL_EVIDENCE}\n\n默认人工记录\n`;
  const existing = existingPrefix + manual;
  const updated = preserveManualEvidence(generated, existing);
  const generatedPrefix = generated.slice(0, generated.indexOf(MANUAL_EVIDENCE)).replace(/\r\n|\n/g, newline);
  assert.equal(updated, generatedPrefix + manual);
  assert.equal(updated.slice(updated.indexOf(MANUAL_EVIDENCE)), manual, 'the marker and manual section remain byte-for-byte identical');
});

test('cooperative multiplayer rules do not apply to TH09 versus mode', () => {
  const checks = checklist.checks.filter(check => check.id.startsWith('MP-RULE-'));
  assert.equal(checks.length, 5);
  for (const check of checks) {
    assert.equal(check.profile, 'multiplayer-cooperative');
    assert.match(notApplicable(check, 'th09', 'multiplayer'), /不是合作玩法/);
    assert.equal(notApplicable(check, 'th08', 'multiplayer'), null);
    assert.equal(notApplicable(check, 'th09', 'normal'), '单人模式');
  }
});

test('a missing checklist row fails', () => {
  const markdown = adaptationMarkdown(port).replace(/^\| BUILD-01 \|.*\n/m, '');
  assert.ok(validateAdaptationMarkdown(markdown, { port, checklist }).some(issue => issue.includes('缺少清单编号：BUILD-01')));
});

test('verified without an evidence link fails', () => {
  const markdown = rowWithStatus(adaptationMarkdown(port), 'BUILD-01', 0, '已验证', '已完成');
  assert.ok(validateAdaptationMarkdown(markdown, { port, checklist }).some(issue => issue.includes('已验证但没有证据链接')));
});

test('required high-refresh behavior cannot be marked not applicable', () => {
  const markdown = rowWithStatus(adaptationMarkdown(port), 'DISPLAY-02', 0, '不适用', '本机不测高刷新');
  assert.ok(validateAdaptationMarkdown(markdown, { port, checklist }).some(issue => issue.includes('DISPLAY-02/normal 不能标为“不适用”')));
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
