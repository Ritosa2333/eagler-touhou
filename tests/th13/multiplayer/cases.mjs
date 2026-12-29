import {readFileSync, realpathSync, statSync} from 'node:fs';
import {join} from 'node:path';

const suites = JSON.parse(readFileSync(new URL('cases.json', import.meta.url)));

function stages(through, scope) {
  if (!/^M[1-9]$/.test(through) || !['current', 'cumulative'].includes(scope))
    throw Error('无效的多人测试范围 ' + through + ' ' + scope);
  const last = Number(through.slice(1));
  return scope === 'current' ? [last] : Array.from({length: last}, (_, i) => i + 1);
}

function caseFile(layer, name) {
  const valid = layer === 'native'
    ? /^(?:(?:session|mixer|application)\/)?\w+_test\.cpp$/
    : /^\w+\.mjs$/;
  if (!valid.test(name)) throw Error('无效的多人测试路径 ' + name);
  const file = join(import.meta.dirname, layer, name);
  if (realpathSync(file) !== file || !statSync(file).isFile())
    throw Error('无效的多人测试文件 ' + name);
  return {name, file};
}

export function selectCases(layer, {through, scope, cases = []}) {
  const byId = new Map();
  for (const row of suites[layer]) {
    if (!/^m[1-9]\.[a-z0-9_]+$/.test(row.id) || byId.has(row.id))
      throw Error('重复或无效的 ' + layer + ' 用例 ' + row.id);
    byId.set(row.id, row);
  }
  const allowed = stages(through, scope ?? (cases.length ? 'current' : 'cumulative'));
  const wanted = cases.length ? cases : suites[layer]
    .filter(entry => !entry.manual && allowed.includes(Number(entry.id[1])))
    .map(entry => entry.id);
  if (!wanted.length || new Set(wanted).size !== wanted.length)
    throw Error('多人测试选择为空或重复 ' + wanted);
  return wanted.map(id => {
    const entry = byId.get(id);
    if (!entry || !allowed.includes(Number(id[1]))) throw Error('未登记或超出范围的 ' + layer + ' 用例 ' + id);
    const {files, tests} = entry;
    if (!Array.isArray(files) || !files.length || new Set(files).size !== files.length)
      throw Error('用例文件为空或重复 ' + id);
    if (layer === 'native' && (!Array.isArray(tests) || !tests.length || new Set(tests).size !== tests.length ||
        tests.some(name => typeof name !== 'string' || !/^\w+$/.test(name))))
      throw Error('原生测试块为空、无效或重复 ' + id);
    return {id, files: files.map(name => caseFile(layer, name)), tests, movementOnly: entry.movementOnly === true};
  });
}

const nativeBlocks = new Set(suites.native.flatMap(entry => entry.tests));

export function readBlocks(stdout, requestedBlocks) {
  const registered = new Set();
  const unassigned = [];
  const blocks = [];
  let lastBlock = null;
  for (const line of stdout.split(/\r?\n/)) {
    const registration = line.match(/^# registered: (.+)$/);
    if (registration) {
      const name = registration[1];
      if (!nativeBlocks.has(name) || registered.has(name)) unassigned.push(name);
      registered.add(name);
      continue;
    }
    const okMatch = line.match(/^(not )?ok \d+ - (.+)$/);
    if (okMatch) {
      lastBlock = {name: okMatch[2], failed: Boolean(okMatch[1]), assertions: 0};
      blocks.push(lastBlock);
      continue;
    }
    const assertMatch = line.match(/^# assertions: (\d+)$/);
    if (assertMatch && lastBlock) lastBlock.assertions = Number(assertMatch[1]);
  }
  const totalAssertions = blocks.reduce((sum, block) => sum + block.assertions, 0);
  const remaining = new Set(requestedBlocks);
  const complete = unassigned.length === 0 && blocks.length > 0 && blocks.every(block =>
    registered.has(block.name) && remaining.delete(block.name) && !block.failed && block.assertions > 0) &&
    remaining.size === 0;
  return {blocks, totalAssertions, complete, unassigned};
}
