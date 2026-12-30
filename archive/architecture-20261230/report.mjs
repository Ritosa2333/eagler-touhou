// 汇总同一基线的交接摘录。只数接收方已裁定的结果，不执行测试或更改仓库。
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const here = name => fileURLToPath(new URL(name, import.meta.url));
const lines = file => readFileSync(file, 'utf8').trim().split(/\r?\n/);
const survey = name => lines(here(name)).slice(1).map(line => line.split('\t'));
const states = ['已验', '部分', '失败', '阻塞', '待验'];
const groups = [...'甲乙丙丁戊己'];
const scope = new Map();
function include(key, kind, owner, next) {
  if (!groups.includes(owner) || scope.has(key)) throw new Error('核对调查范围 ' + key);
  scope.set(key, {kind, owner, next, state: '待验'});
}
for (const [edges, owner, reviewer] of survey('checks.tsv')) {
  include(edges.split(' ')[0], '图', owner, '按图验 ' + edges + '，交' + reviewer + '复验');
}
for (const [owner, game, mode] of survey('modes.tsv')) {
  for (const platform of ['Web', 'Windows', 'Android']) include([game, mode, platform].join('/'), '端', owner, '核成品与重开');
  if (mode === 'multiplayer') include('07e/' + game, '联机', '己', owner + '组提供实测，交甲复验');
}
for (const [name, owner] of Object.entries({新增作品:'戊', 增加平台:'乙', 替换核心:'丁', 修改规则:'己'})) {
  include('演练/' + name, '维护', owner, '交改动、反例和撤回结果');
}

const header = '| 键 | 状态 | 版本和输入 | 读到的结果与证据 | 还差什么 |';
const placeholder = /^(?:[-—…]+|待填|待补|待定|待验|无|暂无|TODO|TBD|N\/A)$/iu;
const reports = process.argv.slice(2);
function handoff(owner) {
  console.log('# ' + owner + '组交接\n');
  console.log(header);
  console.log('| --- | --- | --- | --- | --- |');
  for (const [key, item] of scope) {
    if (item.owner !== owner) continue;
    console.log(item.row ?? ('| ' + key + ' | 待验 | 待填 | 待填 | ' + item.next + ' |'));
  }
}

if (reports[0] === '--template') {
  if (reports.length !== 2 || !groups.includes(reports[1])) throw new Error('用 --template 指定一组，甲乙丙丁戊己任选其一');
  handoff(reports[1]);
} else if (reports[0] === '--group') {
  const [, group, ...files] = reports;
  if (!groups.includes(group) || !files.length) throw new Error('用 --group 指定一组和交接文件');
  summarize(files, group);
} else {
  summarize(reports);
}

function summarize(files, group) {
  for (const file of files.length ? files : [here('README.md')]) {
    const text = lines(file).map(line => line.trim());
    const start = text.indexOf(header);
    if (start < 0) throw new Error(file + ' 缺交接表，请复制验收指南中的表头');
    const duplicate = text.indexOf(header, start + 1);
    if (duplicate >= 0) throw new Error(file + ':' + (duplicate + 1) + ' 每个文件只放一张交接表');
    if (!/^\|(?:\s*:?-{3,}:?\s*\|){5}$/.test(text[start + 1])) {
      throw new Error(file + ':' + (start + 2) + ' 表头下应有五列分隔线');
    }
    let i = start + 2;
    for (; text[i]; ++i) {
      const at = file + ':' + (i + 1);
      const cells = text[i].split('|').map(value => value.trim());
      if (cells.length !== 7 || cells[0] || cells[6] || cells.slice(1, 6).some(value => !value)) {
        throw new Error(at + ' 必须填写五列，行首和行尾各有一根竖线，列内不用竖线');
      }
      const [, key, state, input, proof] = cells;
      const entry = scope.get(key);
      if (!entry) throw new Error(at + ' ' + key + ' 不在本次范围内。图中同一行取第一条连线');
      if (entry.source) throw new Error(at + ' ' + key + ' 与 ' + entry.source + ' 重复，先合并证据');
      if (!states.includes(state)) throw new Error(at + ' 状态应为 ' + states.join('、'));
      if (['已验', '部分', '失败'].includes(state) && (placeholder.test(input) || placeholder.test(proof))) {
        throw new Error(at + ' 补齐版本、输入和证据，或先报待验');
      }
      entry.source = at;
      entry.state = state;
      entry.row = text[i];
    }
    if (i === start + 2) throw new Error(file + ':' + (i + 1) + ' 交接表为空');
    for (; i < text.length; ++i) {
      const [, key, state] = text[i].split('|').map(value => value.trim());
      if (scope.has(key) && states.includes(state)) {
        throw new Error(file + ':' + (i + 1) + ' 该行在交接表外。检查表中的空行');
      }
    }
  }

  if (group) return handoff(group);
  const all = Array.from(scope.values());
  console.log('| 责任 | 总数 | ' + states.join(' | ') + ' |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const kind of ['图','端','联机','维护']) {
    const rows = all.filter(item => item.kind === kind);
    const owners = kind === '图' || kind === '端' ? [...groups, '合计'] : ['合计'];
    for (const owner of owners) {
      const items = rows.filter(item => owner === '合计' || item.owner === owner);
      const counts = states.map(state => items.filter(item => item.state === state).length);
      console.log('| ' + [kind + ' ' + owner, items.length, ...counts].join(' | ') + ' |');
    }
  }
  console.log('\n未附本轮结论的项目计入待验。汇总仅检查表格、范围与重复项，证据由接收组核对。');
}
