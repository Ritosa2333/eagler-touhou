import {existsSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {inspectInputs, sourceIdentity, targets} from '../../../tools/ports/inputs.mjs';
import {selectCases} from './cases.mjs';

export function request(layer, argv) {
  const {values} = parseArgs({args: argv, options: {
    through: {type: 'string'}, case: {type: 'string', multiple: true},
    report: {type: 'string'}, 'source-digest': {type: 'string'},
    ...(layer === 'native' ? {scope: {type: 'string'}, jobs: {type: 'string'}} : {}),
  }});
  return prepareRequest(layer, values);
}

export function prepareRequest(layer, values) {
  const {through, scope, report} = values;
  if (!report || existsSync(report)) throw Error('--report 须指定新的报告文件');
  if (layer === 'native' && !scope) throw Error('请指定 --scope current 或 cumulative');
  const selected = selectCases(layer, {through, scope, cases: values.case});
  const target = values.target ?? targets({game: 'th13', variant: 'multiplayer'})[0];
  const files = inspectInputs(target).inputFiles;
  const sourceDigest = sourceIdentity(files);
  if (values['source-digest'] != null && values['source-digest'] !== sourceDigest)
    throw Error('多人测试的源码与指定摘要不符');
  return {target, files, through, report, selected, sourceDigest, jobs: Number(values.jobs ?? 3)};
}
