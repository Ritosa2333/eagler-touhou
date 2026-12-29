#!/usr/bin/env node
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, posix, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX_PATH = 'docs/INDEX.md';
const DOCUMENT_EXTENSIONS = new Set(['.md', '.markdown', '.mdx', '.rst', '.adoc', '.asciidoc']);
const CATEGORY_ORDER = [
  '项目入口', '玩家指南', '架构说明', '开发指南', '作品差异', '迁移分工', '项目文档',
  '协作约定', 'CI 与协作模板', '其他说明', '文档总表',
];
const FOLDED_CATEGORIES = ['迁移记录', '上游资料', '随包说明', '许可证与声明', '历史记录'];
const INSTRUCTION_TEXT_NAMES = /^(?:agents?|workspace|license|licence|copying|notice|readme|contribut(?:ing|ors?)|install(?:ation)?|setup|build|development|instructions?|guide|manual|documentation|security|support|usage|faq|changelog|changes|history|authors?|acknowledg(?:e)?ments?)(?:[._ -].*)?\.txt$/i;
const LICENSE_TEXT_NAME = /(?:^|[._ -])(?:licen[cs]es?|copying|notices?|ofl)(?:[._ -]|$)/i;
const NUMERIC_DUMP_NAME = /^(?:\d+(?:[._-]\d+)*|[a-f0-9]{32,})\.txt$/i;

function slash(path) { return path.replaceAll('\\', '/'); }

function git(root, args, options = {}) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: options.encoding ?? 'utf8',
    maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}

function nulSeparated(output) {
  return output.split('\0').filter(Boolean).map(slash);
}

function isLicense(path) {
  const name = posix.basename(path);
  return LICENSE_TEXT_NAME.test(name) || /(?:^|\/)licen[sc]es?\//i.test(path) || /^MIT-.*\.txt$/i.test(name);
}

export function isDocumentationPath(path) {
  const name = path.split('/').at(-1) ?? '';
  const extension = extname(name).toLowerCase();
  if (DOCUMENT_EXTENSIONS.has(extension) || (path.startsWith('docs/play/') && extension === '.html')) return true;
  // A notice controller or a generated notice page is code/output, not prose.
  if (!['', '.txt', '.license', '.licence', '.copying', '.eagler-common'].includes(extension)) return false;
  if (isLicense(path)) return true;
  if (extension !== '.txt' || NUMERIC_DUMP_NAME.test(name)) return false;
  return INSTRUCTION_TEXT_NAMES.test(name) || path.startsWith('docs/');
}

function removeJavaScriptComments(source) {
  let output = '';
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  let escaped = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (lineComment) {
      if (char === '\n') { lineComment = false; output += '\n'; }
      else output += ' ';
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { output += '  '; i++; blockComment = false; }
      else output += char === '\n' ? '\n' : ' ';
      continue;
    }
    if (quote) {
      output += char;
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') { output += '  '; i++; lineComment = true; continue; }
    if (char === '/' && next === '*') { output += '  '; i++; blockComment = true; continue; }
    if (char === '"' || char === "'" || char === '`') quote = char;
    output += char;
  }
  return output;
}

function blankLines(value) { return value.replace(/[^\n]/g, ' '); }

function stripCodeAndComments(source, extension, stripInline = true) {
  const lines = source.split(/\r?\n/);
  let fence = null;
  let inComment = false;
  let rstIndent = null;
  const output = [];
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (fence) {
      output.push('');
      if (new RegExp(`^\\s{0,3}${fence[0]}{${fence.length},}\\s*$`).test(line)) fence = null;
      continue;
    }
    if (extension === '.md' || extension === '.markdown' || extension === '.mdx') {
      const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (match) { fence = match[1]; output.push(''); continue; }
    }
    if (extension === '.adoc' || extension === '.asciidoc') {
      if (/^\s*----\s*$/.test(line)) { fence = '----'; output.push(''); continue; }
    }
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      output.push('');
      continue;
    }
    const commentAt = line.indexOf('<!--');
    if (commentAt >= 0) {
      if (line.indexOf('-->', commentAt + 4) < 0) inComment = true;
      output.push(line.slice(0, commentAt));
      continue;
    }
    if (extension === '.rst') {
      const indent = line.match(/^(\s*)\S/)?.[1].length ?? 0;
      if (rstIndent !== null) {
        if (!trimmed || indent > rstIndent) { output.push(''); continue; }
        rstIndent = null;
      }
      if (/::\s*$/.test(line)) rstIndent = indent;
    }
    output.push(line);
  }
  let cleaned = output.join('\n');
  if (stripInline) cleaned = cleaned.replace(/(`+)(?!`)([^\n]*?)\1/g, (_match, _ticks, inner) => blankLines(inner));
  return cleaned;
}

function markdownDestination(raw) {
  let value = raw.trim();
  if (value.startsWith('<') && value.includes('>')) value = value.slice(1, value.indexOf('>'));
  else value = value.replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, '').trim();
  return value.replace(/\\([\\()])/g, '$1');
}

function markdownInlineLinks(source) {
  const links = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== '[') continue;
    const labelStart = i + 1;
    let cursor = labelStart;
    let bracketDepth = 1;
    let escaped = false;
    for (; cursor < source.length; cursor++) {
      const char = source[cursor];
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === '[') bracketDepth++;
      if (char === ']' && --bracketDepth === 0) break;
    }
    if (cursor >= source.length || source[cursor + 1] !== '(') continue;
    const label = source.slice(labelStart, cursor);
    let destinationStart = cursor + 2;
    let depth = 1;
    let inAngle = false;
    let quote = null;
    escaped = false;
    cursor = destinationStart;
    for (; cursor < source.length; cursor++) {
      const char = source[cursor];
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (quote) { if (char === quote) quote = null; continue; }
      if (inAngle) { if (char === '>') inAngle = false; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === '<') { inAngle = true; continue; }
      if (char === '(') depth++;
      if (char === ')' && --depth === 0) break;
    }
    if (cursor >= source.length) continue;
    links.push({ target: markdownDestination(source.slice(destinationStart, cursor)), label, index: i });
    i = cursor;
  }
  return links;
}

export function extractDocumentLinks(source, extension = '.md') {
  const cleaned = stripCodeAndComments(source, extension.toLowerCase());
  const links = [];
  const add = (target, label, index, kind) => {
    if (!target) return;
    links.push({ target: target.trim(), label: (label ?? '').trim(), line: 1 + cleaned.slice(0, index).split('\n').length - 1, kind });
  };

  for (const link of markdownInlineLinks(cleaned)) add(link.target, link.label, link.index, 'markdown');
  for (const match of cleaned.matchAll(/^\s{0,3}\[([^\]]+)\]:\s*(\S+)(?:\s+.*)?$/gm)) {
    add(markdownDestination(match[2]), match[1], match.index, 'markdown-reference');
  }
  for (const match of cleaned.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const label = (match[4] ?? '').replace(/<[^>]*>/g, '').trim();
    add(match[1] ?? match[2] ?? match[3], label, match.index, 'html-anchor');
  }
  for (const match of cleaned.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    add(match[1] ?? match[2] ?? match[3], '', match.index, 'html');
  }
  if (extension.toLowerCase() === '.rst') {
    for (const match of cleaned.matchAll(/^\s*\.\.\s+image::\s*(\S+)/gm)) add(match[1], '', match.index, 'rst-image');
    for (const match of cleaned.matchAll(/^\s*\.\.\s+(?:include|download)::\s*(\S+)/gm)) add(match[1], '', match.index, 'rst-include');
    for (const match of cleaned.matchAll(/^\s*\.\.\s+_[^:]+:\s*(\S+)/gm)) add(match[1], '', match.index, 'rst-target');
    for (const match of cleaned.matchAll(/`([^`<>]+?)\s*<([^>]+)>`_/g)) add(match[2], match[1], match.index, 'rst-inline');
    for (const match of cleaned.matchAll(/:doc:`([^`]+)`/g)) add(match[1], '', match.index, 'rst-doc');
    const rstLines = cleaned.split('\n');
    let offset = 0;
    for (let i = 0; i < rstLines.length; i++) {
      const directive = rstLines[i].match(/^(\s*)\.\.\s+toctree::\s*$/);
      if (directive) {
        const baseIndent = directive[1].length;
        let lineOffset = offset + rstLines[i].length + 1;
        for (let j = i + 1; j < rstLines.length; j++) {
          const line = rstLines[j];
          const trimmed = line.trim();
          const indent = line.match(/^\s*/)?.[0].length ?? 0;
          if (!trimmed) { lineOffset += line.length + 1; continue; }
          if (indent <= baseIndent) break;
          if (!trimmed.startsWith(':')) add(trimmed, '', lineOffset, 'rst-toctree');
          lineOffset += line.length + 1;
        }
      }
      offset += rstLines[i].length + 1;
    }
  }
  if (extension.toLowerCase() === '.adoc' || extension.toLowerCase() === '.asciidoc') {
    for (const match of cleaned.matchAll(/\b(?:link|image)::?([^\s\[]+)\[[^\]]*\]/g)) add(match[1], '', match.index, 'asciidoc');
    for (const match of cleaned.matchAll(/\binclude::([^\s\[]+)\[[^\]]*\]/g)) add(match[1], '', match.index, 'asciidoc-include');
    for (const match of cleaned.matchAll(/<<([^,>]+)(?:,([^>]*))?>>/g)) add(match[1], match[2] ?? '', match.index, 'asciidoc-xref');
    for (const match of cleaned.matchAll(/\bxref:([^\s\[]+)\[[^\]]*\]/g)) add(match[1], '', match.index, 'asciidoc-xref');
  }

  const deduplicated = new Map();
  for (const link of links) {
    const key = `${link.target}\0${link.line}`;
    const current = deduplicated.get(key);
    if (!current || (!current.label && link.label)) deduplicated.set(key, link);
  }
  return [...deduplicated.values()];
}

function externalTarget(target) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target);
}

function decodeUrlPart(value) {
  try { return decodeURIComponent(value); }
  catch { return null; }
}

function targetParts(target) {
  const hash = target.indexOf('#');
  const rawPath = hash >= 0 ? target.slice(0, hash) : target;
  const fragment = hash >= 0 ? target.slice(hash + 1) : '';
  const query = rawPath.indexOf('?');
  const path = query >= 0 ? rawPath.slice(0, query) : rawPath;
  const decodedPath = decodeUrlPart(path);
  const decodedFragment = decodeUrlPart(fragment);
  return { path: decodedPath, fragment: decodedFragment, invalidEncoding: decodedPath === null || decodedFragment === null };
}

function headingText(line) {
  return line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/\s+#+\s*$/, '').trim();
}

function slugHeading(value) {
  return value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#39);/gi, ' ')
    .trim().toLowerCase()
    .replace(/[^\p{L}\p{N}_\-\s]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function documentAnchors(source, extension = '.md') {
  source = stripCodeAndComments(source, extension, false);
  const anchors = new Set();
  const explicit = [...source.matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/gi)];
  for (const match of explicit) anchors.add(match[1]);
  for (const match of source.matchAll(/^\s*\.\.\s+_([^:]+):/gm)) anchors.add(match[1].trim());
  for (const match of source.matchAll(/\[\[([^,\]]+)(?:,[^\]]*)?\]\]/g)) anchors.add(match[1].trim());
  for (const match of source.matchAll(/\{#([^}]+)\}/g)) anchors.add(match[1].trim());
  for (const match of source.matchAll(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = slugHeading(headingText(match[0]));
    if (!base) continue;
    let slug = base;
    let suffix = 0;
    while (anchors.has(slug)) slug = `${base}-${++suffix}`;
    anchors.add(slug);
  }
  if (extension === '.adoc' || extension === '.asciidoc') {
    for (const match of source.matchAll(/^\s{0,3}={1,6}\s+(.+?)\s*$/gm)) {
      const slug = slugHeading(match[1]);
      if (slug) anchors.add(slug);
    }
  }
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim() || !/^\s*(?:=+|-+|~+|\^+|"+|#+|\*+|\++|`+|:+|'+){3,}\s*$/.test(lines[i + 1])) continue;
    const base = slugHeading(lines[i].trim());
    if (base) anchors.add(base);
  }
  for (const match of source.matchAll(/^\s*\[#([^\]]+)\]\s*$/gm)) anchors.add(match[1]);
  return anchors;
}

function directoriesOf(paths) {
  const directories = new Set(['.']);
  for (const path of paths) {
    let dir = posix.dirname(path);
    while (!directories.has(dir)) {
      directories.add(dir);
      dir = posix.dirname(dir);
    }
  }
  return directories;
}

export function checkDocumentLinks({
  docPath, content, root = PROJECT_ROOT, knownPaths = new Set(), directories = directoriesOf(knownPaths), readIndexedFile,
}) {
  const issues = [];
  const ext = extname(docPath).toLowerCase();
  const siteContent = docPath.startsWith('docs/play/');
  if (!DOCUMENT_EXTENSIONS.has(ext) && !siteContent) return issues;
  const exists = path => knownPaths.size
    ? knownPaths.has(path) || directories.has(path.replace(/\/$/, ''))
    : existsSync(resolve(root, path));
  const appRoutes = siteContent
    ? readDocument('launcher/app/routes.ts', root, knownPaths, readIndexedFile)
    : null;
  const appRoutePaths = appRoutes ? reactRouterPathSet(appRoutes) : new Set();
  const links = extractDocumentLinks(content, ext);
  for (const link of links) {
    const repoPath = link.target.match(/^https:\/\/github\.com\/Ritosa2333\/eagler-touhou\/(?:blob|tree)\/main\/(.+)$/i)?.[1];
    const target = repoPath ?? link.target;
    if (!target || externalTarget(target)) continue;
    const parts = targetParts(target);
    if (parts.invalidEncoding) {
      issues.push(`${docPath}:${link.line} 链接包含无效百分号编码：${target}`);
      continue;
    }
    if (!parts.path) {
      if (parts.fragment && !documentAnchors(content, ext).has(parts.fragment)) issues.push(`${docPath}:${link.line} 找不到本页锚点 #${parts.fragment}。`);
      continue;
    }
    const published = siteContent && !repoPath;
    const linkPath = slash(parts.path);
    if (linkPath.startsWith('/') && !published && docPath.split('/').includes('archive')) continue;
    const rootRelative = repoPath || linkPath.startsWith('/');
    const baseDestination = published
      ? posix.join('launcher/public', posix.resolve('/', linkPath))
      : posix.join(rootRelative ? '.' : posix.dirname(docPath), linkPath);
    const absolute = resolve(root, baseDestination);
    if (absolute !== root && !absolute.startsWith(root + sep)) {
      issues.push(`${docPath}:${link.line} 链接越出仓库根目录：${link.target}`);
      continue;
    }
    let inferredExtensions = ['.md', '.markdown', '.mdx', '.rst', '.adoc', '.asciidoc', '.html', '.htm'];
    if (link.kind.startsWith('rst')) inferredExtensions = ['.rst', '.md', '.markdown', '.html'];
    if (link.kind.startsWith('asciidoc')) inferredExtensions = ['.adoc', '.asciidoc', '.md', '.html'];
    const candidates = extname(baseDestination)
      ? [baseDestination]
      : [baseDestination, ...inferredExtensions.map(extension => `${baseDestination}${extension}`),
        ...['README.md', 'README.rst', 'README.adoc'].map(name => posix.join(baseDestination, name))];
    const destination = candidates.find(exists);
    if (!destination) {
      if (published && appRoutePaths.has(posix.relative('launcher/public', baseDestination))) continue;
      issues.push(`${docPath}:${link.line} 链接目标不存在：${target}`);
      continue;
    }
    if (!parts.fragment || /^L\d+(?:-L\d+)?$/i.test(parts.fragment)) continue;
    const targetExtension = extname(destination).toLowerCase();
    if (![...DOCUMENT_EXTENSIONS, '.html', '.htm', '.svg'].includes(targetExtension)) continue;
    const targetContent = readDocument(destination, root, knownPaths, readIndexedFile);
    if (targetContent === null) continue;
    if (!documentAnchors(targetContent, targetExtension).has(parts.fragment)) {
      issues.push(`${docPath}:${link.line} ${destination} 没有锚点 #${parts.fragment}。`);
    }
  }
  return issues;
}

function reactRouterPathSet(source) {
  const uncommented = removeJavaScriptComments(source);
  return new Set([...uncommented.matchAll(/\broute\s*\(\s*(['"])([^'"\r\n]+)\1\s*,/g)].map(match => match[2]));
}

function readDocument(path, root, knownPaths, readIndexedFile) {
  const absolute = resolve(root, path);
  try {
    if (existsSync(absolute) && statSync(absolute).isFile()) return readFileSync(absolute, 'utf8');
  } catch { /* Fall through to the index for sparse checkout. */ }
  if (knownPaths.has(path) && readIndexedFile) return readIndexedFile(path);
  return null;
}

export function documentTitle(path, content) {
  const extension = extname(path).toLowerCase();
  if (path === INDEX_PATH) return '文档总表';
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  let frontMatter = false;
  const usable = [];
  for (const line of lines) {
    if (line.trim() === '---' && !usable.length) { frontMatter = !frontMatter; continue; }
    if (frontMatter) continue;
    usable.push(line);
  }
  for (let i = 0; i < usable.length; i++) {
    const line = usable[i].trim();
    if (!line) continue;
    if (extension === '.html') {
      const heading = line.match(/<h[1-6]\b[^>]*>(.*?)<\/h[1-6]>/i);
      if (heading) return heading[1].replace(/<[^>]*>/g, '').trim();
    }
    const markdown = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (markdown) return markdown[1].replace(/[`*_]/g, '').trim();
    const asciidoc = line.match(/^=\s+(.+)$/);
    if (asciidoc) return asciidoc[1].trim();
    if (extension === '.rst' && i + 1 < usable.length && /^\s*(?:=+|-+|~+|\^+|"+|#+|\*+|\++|`+|:+|'+){3,}\s*$/.test(usable[i + 1])) return line;
    if (extension === '.txt' && line.length <= 120 && !/^\s*(?:SPDX-License-Identifier:|Copyright\b)/i.test(line)) return line;
    if (line.startsWith('#')) return line.replace(/^#+\s*/, '').trim();
    break;
  }
  const basename = path.split('/').at(-1) ?? path;
  if (/^readme\./i.test(basename)) {
    const parent = path.split('/').at(-2);
    return parent ? `${parent} README` : '项目 README';
  }
  return basename.replace(/\.[^.]+$/, '').replaceAll('-', ' ');
}

export function documentCategory(path) {
  const name = posix.basename(path);
  if (isLicense(path) || /^(?:AUTHORS|ACKNOWLEDGEMENTS?)(?:\.|$)/i.test(name)) return '许可证与声明';
  if (['launcher/ASSETS.md', 'launcher/THIRD_PARTY.md', 'launcher/app/components/launcher/tracker-attribution.md',
       'native/assets/fonts/README.md'].includes(path)) return '许可证与声明';
  if (['native/ios/Runner/Assets.xcassets/LaunchImage.imageset/README.md',
       'common/families/pc98/pmd-player/pmd-core/README.md'].includes(path)) return '上游资料';
  if (path === 'launcher/README.md') return '随包说明';
  if (path.split('/').includes('archive') || path.startsWith('docs/history/') || /^CHANGELOG\.txt$/i.test(name)) return '历史记录';
  if (/(?:^|\/)(?:third[_-]?party|vendor(?:ed)?|upstream)\//i.test(path) || /^README-UPSTREAM\./i.test(name)) return '上游资料';
  if (path.includes('/payload/') || path.includes('/tools/standalone/')) return '随包说明';
  if (path === INDEX_PATH) return '文档总表';
  if (['docs/README.md', 'README.md', 'README.en.md', 'CONTRIBUTING.md', 'WORKSPACE.md'].includes(path)) return '项目入口';
  if (name === 'AGENTS.md') return '协作约定';
  if (path.startsWith('docs/play/')) return '玩家指南';
  if (path.startsWith('docs/design/')) return '架构说明';
  if (path.startsWith('docs/dev/')) return '开发指南';
  if (path === 'docs/games.md' || path.startsWith('docs/games/')) return '作品差异';
  if (path === 'docs/migration.md') return '迁移分工';
  if (path.startsWith('docs/migration/')) return '迁移记录';
  if (path.startsWith('docs/')) return '项目文档';
  if (path.startsWith('.github/')) return 'CI 与协作模板';
  return '其他说明';
}

export function documentPlacementIssue(path) {
  if (!DOCUMENT_EXTENSIONS.has(extname(path).toLowerCase())) return null;
  if (!/^(?:common|launcher|native|ports|services|tests|tools)\//.test(path)) return null;
  if (['历史记录', '许可证与声明', '上游资料', '随包说明'].includes(documentCategory(path))) return null;
  if (posix.basename(path).toUpperCase() === 'ADAPTATION.MD') {
    return `${path} 是已撤除的适配表。用构建结果和共用测试验证，接入方法写入 docs/dev/。`;
  }
  return `${path} 分散在源码目录。请把通用说明合入 docs/ 下的对应主题，作品差异写入 docs/games.md。`;
}

export function renderDocumentIndex(documents, { root = PROJECT_ROOT } = {}) {
  const categoryRank = new Map(CATEGORY_ORDER.map((category, index) => [category, index]));
  const compareText = (left, right) => left < right ? -1 : left > right ? 1 : 0;
  const sorted = [...documents].sort((a, b) =>
    (categoryRank.get(a.category) ?? CATEGORY_ORDER.length) - (categoryRank.get(b.category) ?? CATEGORY_ORDER.length) || compareText(a.path, b.path));
  const lines = [
    '# 文档总表',
    '',
    '第一次阅读请从[文档首页](README.md)开始。',
    '',
    `本表按用途列出 ${sorted.length} 份文档，包括许可和历史记录。运行 \`npm run docs:index\` 更新。`,
    '',
  ];
  const sections = new Map(['', ...FOLDED_CATEGORIES].map(name => [name, []]));
  for (const document of sorted) {
    const rows = sections.get(document.category) ?? sections.get('');
    const destination = slash(relative(resolve(root, 'docs'), resolve(root, document.path))) || 'INDEX.md';
    const title = document.title.replaceAll('|', '｜').replace(/\s+/g, ' ').trim();
    rows.push(`| ${document.category} | [${document.path}](${destination}) | ${title} |`);
  }
  for (const [name, rows] of sections) {
    if (!rows.length) continue;
    if (name) lines.push('<details>', `<summary>${name}（${rows.length}）</summary>`, '');
    lines.push('| 类别 | 路径 | 标题 |', '| --- | --- | --- |', ...rows);
    if (name) lines.push('', '</details>');
    lines.push('');
  }
  return lines.join('\n');
}

function repositoryState(root) {
  const listedResult = git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'buffer' });
  if (listedResult.status !== 0) throw new Error(listedResult.stderr.toString('utf8').trim() || '无法读取 Git 文档清单');
  const deletedResult = git(root, ['ls-files', '--deleted', '-z'], { encoding: 'buffer' });
  if (deletedResult.status !== 0) throw new Error(deletedResult.stderr.toString('utf8').trim() || '无法读取 Git 删除清单');
  const allPaths = new Set(nulSeparated(listedResult.stdout.toString('utf8')));
  const deleted = nulSeparated(deletedResult.stdout.toString('utf8'));
  for (const path of deleted) allPaths.delete(path);
  const sparseResult = git(root, ['config', '--bool', 'core.sparseCheckout']);
  const sparse = sparseResult.status === 0 && sparseResult.stdout.trim() === 'true';
  return { allPaths, sparse };
}

function readIndexedFile(root, path) {
  const result = git(root, ['show', `:${path}`], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) return null;
  return result.stdout.toString('utf8');
}

function collectDocuments(root, allPaths) {
  const documents = [];
  const readIndexed = path => readIndexedFile(root, path);
  for (const path of allPaths) {
    if (!isDocumentationPath(path)) continue;
    const content = readDocument(path, root, allPaths, readIndexed);
    if (content !== null && isGeneratedValue(path, content)) continue;
    documents.push({ path, content, title: documentTitle(path, content ?? ''), category: documentCategory(path) });
  }
  return documents;
}

function isGeneratedValue(path, content) {
  if (extname(path).toLowerCase() !== '.txt' || isLicense(path)) return false;
  if (/^[a-f0-9]{7,64}$/i.test(content.trim())) return true;
  const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 8) return false;
  const numeric = lines.filter(line => /^[\d\s,.;:+\-eExXa-fA-F%()]+$/.test(line)).length;
  return numeric / lines.length >= 0.9;
}

function addDocumentLinkChecks(root, allPaths, documents) {
  const issues = [];
  const readIndexed = path => readIndexedFile(root, path);
  const directories = directoriesOf(allPaths);
  for (const document of documents) {
    if (document.content === null) {
      issues.push(`${document.path} 已登记但工作区与 Git index 均无法读取。`);
      continue;
    }
    const misplaced = documentPlacementIssue(document.path);
    if (misplaced) issues.push(misplaced);
    issues.push(...checkDocumentLinks({
      docPath: document.path,
      content: document.content,
      root,
      knownPaths: allPaths,
      directories,
      readIndexedFile: readIndexed,
    }));
  }
  return issues;
}

export function assertIndexWriteAllowed(documents) {
  const unreadable = documents.filter(document => document.content === null);
  if (unreadable.length) throw new Error(`生成总表前需要读取这些文档：${unreadable.map(document => document.path).join('、')}。请检查工作区或 Git 索引中的文件。`);
}

export function runChecks({ root = PROJECT_ROOT, writeIndex = false } = {}) {
  const issues = [];
  const { allPaths, sparse } = repositoryState(root);
  const documents = collectDocuments(root, allPaths);
  let index = documents.find(document => document.path === INDEX_PATH);
  if (writeIndex) {
    assertIndexWriteAllowed(documents);
    if (!index) {
      index = { path: INDEX_PATH, category: documentCategory(INDEX_PATH), title: documentTitle(INDEX_PATH, '') };
      documents.push(index);
      allPaths.add(INDEX_PATH);
    }
    index.content = renderDocumentIndex(documents, { root });
    writeFileSync(resolve(root, INDEX_PATH), index.content, 'utf8');
  } else if (!index) {
    issues.push('缺少 docs/INDEX.md。运行 npm run docs:index 生成。');
  } else if (index.content?.replaceAll('\r\n', '\n') !== renderDocumentIndex(documents, { root })) {
    issues.push('docs/INDEX.md 与当前文档不一致。运行 npm run docs:index 更新。');
  }

  const progressRenderer = resolve(root, 'tools/docs/render-touhou-progress.mjs');
  if (existsSync(progressRenderer) && existsSync(resolve(root, 'docs/TOUHOU_PROGRESS.md'))) {
    const progress = spawnSync(process.execPath, [progressRenderer, '--check'], {cwd: root, encoding: 'utf8'});
    if (progress.error || progress.status !== 0) issues.push(`进度图检查失败：${progress.error?.message ?? progress.stderr.trim()}`);
  }
  issues.push(...addDocumentLinkChecks(root, allPaths, documents));
  return { issues, documentCount: documents.length, sparse };
}

function usage() {
  return [
    'node tools/docs/check.mjs',
    'node tools/docs/check.mjs --write-index',
    '',
    '检查文档索引、相对链接、章节锚点、玩家帮助与进度图。',
  ].join('\n');
}

function main(args) {
  if (args.includes('--help') || args.includes('-h')) { console.log(usage()); return; }
  if (args.some(arg => arg !== '--write-index') || args.filter(arg => arg === '--write-index').length > 1) {
    throw new Error(`参数无效。\n${usage()}`);
  }
  const result = runChecks({ writeIndex: args.includes('--write-index') });
  if (result.issues.length) {
    for (const issue of result.issues) console.error(`✗ ${issue}`);
    console.error(`文档检查失败：${result.issues.length} 项；扫描 ${result.documentCount} 份文档。`);
    process.exitCode = 1;
  } else {
    console.log(`文档检查通过：扫描 ${result.documentCount} 份文档。`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
