import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

const indent = row => row.match(/^[ \t]*/)[0].length;
const comment = row => row.replace(/[ \t]+#.*$/, '');

// Quoted values fold each line break into a space; only empty lines stay as breaks.
function foldFlow(rows) {
  let text = rows[0], blanks = 0;
  for (const row of rows.slice(1)) {
    if (!row.trim()) { blanks++; continue; }
    text += (blanks ? '\n'.repeat(blanks) : ' ') + row.trim();
    blanks = 0;
  }
  return text + '\n'.repeat(blanks);
}

// Folded blocks keep the breaks next to a more-indented line or an empty line.
function foldBlock(content) {
  let text = content[0], blanks = 0, more = false;
  for (const row of content.slice(1)) {
    if (!row) { blanks++; continue; }
    const deeper = indent(row) > 0;
    text += (blanks || more || deeper ? '\n'.repeat(Math.max(1, blanks)) : ' ') + row;
    blanks = 0;
    more = deeper;
  }
  return text;
}

function closing(row, mark, from) {
  for (let k = from; k < row.length; k++) {
    if (mark === '"' && row[k] === '\\') { k++; continue; }
    if (row[k] !== mark) continue;
    if (mark === "'" && row[k + 1] === "'") { k++; continue; }
    return k;
  }
  return -1;
}

const escapes = {'"': '"', '\\': '\\', '/': '/', ' ': ' ', 'a': '\a', 'b': '\b', 'e': '\x1b', 'f': '\f',
  'n': '\n', 'r': '\r', 't': '\t', 'v': '\v', '0': '\0'};
const unescape = text => text.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/gs,
  (match, code) => /^[xuU]/.test(code) ? String.fromCodePoint(parseInt(code.slice(1), 16)) : escapes[code] ?? match);

function quoted(lines, start, first, keyIndent, mark) {
  const rows = [first];
  for (let end = start; ; end++) {
    const at = closing(rows[rows.length - 1], mark, rows.length === 1 ? 1 : 0);
    if (at >= 0) {
      rows[rows.length - 1] = rows[rows.length - 1].slice(0, at + 1);
      const text = foldFlow(rows).slice(1, -1);
      return {text: mark === '"' ? unescape(text) : text.replaceAll("''", "'"), end};
    }
    if (end + 1 >= lines.length || (lines[end + 1].trim() && indent(lines[end + 1]) <= keyIndent))
      throw new Error('Unterminated quoted sparse-checkout value at line ' + (start + 1));
    rows.push(lines[end + 1]);
  }
}

function plain(lines, start, first, keyIndent) {
  const rows = [first];
  let end = start;
  while (end + 1 < lines.length && lines[end + 1].trim() && indent(lines[end + 1]) > keyIndent)
    rows.push(lines[++end]);
  return {text: comment(foldFlow(rows)).trim(), end};
}

function block(lines, start, indicator, keyIndent) {
  const rows = [];
  let end = start;
  while (end + 1 < lines.length && (!lines[end + 1].trim() || indent(lines[end + 1]) > keyIndent))
    rows.push(lines[++end]);
  const level = indent(rows.find(row => row.trim()) ?? '');
  const content = rows.map(row => row.trim() ? row.slice(level) : '');
  while (content.length && !content[content.length - 1] && !indicator.endsWith('+')) content.pop();
  return {text: !content.length ? '' : indicator.startsWith('>') ? foldBlock(content) : content.join('\n'), end};
}

export function sparseLists(text) {
  const lines = text.split(/\r?\n/), lists = [];
  let job = '', inJobs = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^jobs:\s*$/.test(lines[i])) inJobs = true;
    else if (/^[^\s#-][^:]*:/.test(lines[i])) inJobs = false;
    const named = inJobs && /^ {2}([A-Za-z0-9_-]+):(?:[ \t]+#.*)?$/.exec(lines[i]);
    if (named) job = named[1];
    if (/^\s*sparse-checkout:\t/.test(lines[i])) throw new Error('Tab after sparse-checkout: is not YAML, line ' + (i + 1));
    const header = /^(\s*)sparse-checkout: *(.*)$/.exec(lines[i]);
    if (!header) continue;
    const keyIndent = header[1].length;
    let first = header[2], start = i;
    while (!first && start + 1 < lines.length && !lines[start + 1].trim()) start++;
    if (!first && start + 1 < lines.length && indent(lines[start + 1]) > keyIndent) first = lines[++start].trim();
    if (!first) continue;
    const literal = /^([|>][+-]?)(?:[ \t]+#.*)?$/.exec(first);
    const value = literal ? block(lines, start, literal[1], keyIndent)
      : first[0] === "'" || first[0] === '"' ? quoted(lines, start, first, keyIndent, first[0])
      : plain(lines, start, first, keyIndent);
    const patterns = value.text.split('\n').map(pattern => pattern.trim()).filter(Boolean);
    if (patterns.length) lists.push({job, patterns});
    i = value.end;
  }
  return lists;
}

export const covers = (patterns, file) =>
  patterns.some(pattern => file === pattern || file.startsWith(pattern.replace(/\/$/, '') + '/'));

export async function frontendImports(root) {
  const found = new Set();
  for (const directory of ['launcher/app', 'launcher/lib'])
    for (const entry of await readdir(join(root, directory), {recursive: true, withFileTypes: true}))
      if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
        for (const asset of (await readFile(join(entry.parentPath, entry.name), 'utf8')).match(/native\/assets\/[A-Za-z0-9_.\/-]+/g) ?? [])
          found.add(asset);
  return [...found];
}

export function sourceRecipes(builds, workspace) {
  const recipes = [];
  for (const [name, entry] of Object.entries(builds.games)) for (const [variant, definition] of Object.entries(entry.variants)) {
    if (!['normal', 'multiplayer'].includes(variant)) continue;
    if (entry.builder === 'prebuilt' && entry.sourceBuild == null && definition.sourceBuild == null) continue;
    const recipe = {...entry.sourceBuild, ...definition.sourceBuild};
    const game = workspace.repositories[definition.workspaceRepository ?? entry.workspaceRepository].replace(/^ports\//, '');
    recipes.push({name: name + ' ' + variant, game, inputs: recipe.workspaceInputs ?? []});
  }
  return recipes;
}
