import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {root} from '../../../tools/ports/inputs.mjs';
import {openingReplay} from '../replay/fixture.mjs';
import {buildNative} from '../build.mjs';
import {readBlocks} from './cases.mjs';
import {prepareRequest, request} from './request.mjs';

const outer = dirname(root);

export function gatePlan(target, directory) {
  return prepareNative(prepareRequest('native', {
    target, through: 'M9', scope: 'cumulative', report: join(directory, 'multiplayer-report.json'),
  }));
}

function prepareNative(args) {
  const {selected} = args;
  const programs = new Map();
  const cases = selected.map(entry => {
    const files = entry.files.map(file => file.name);
    const key = files.join(',');
    if (!programs.has(key)) programs.set(key, {name: 'mp_' + programs.size, files});
    return {...entry, binary: programs.get(key).name};
  });
  const sources = Object.fromEntries([...programs.values()].map(({name, files}) => [name, files]));
  const output = resolve(process.env.TH13_NATIVE_OUTPUT_ROOT ?? join(outer, 'artifacts/mp-native-run'));
  mkdirSync(output, {recursive: true});
  const run = mkdtempSync(join(output, 'run-'));
  const build = resolve(process.env.TH13_NATIVE_RUNNER_CACHE ?? join(run, 'build'));
  return {...args, cases, sources, run, build};
}

export function executeNative({cases, build, report, sourceDigest, through, run}) {
  const timeout = Number(process.env.TH13_NATIVE_TIMEOUT_SECONDS ?? 7200) * 1000;
  if (!Number.isSafeInteger(timeout) || timeout <= 0) throw Error('无效的超时时间');
  const assets = join(outer, 'artifacts/reference/raw');
  const font = join(root, 'common/fonts/msgothic.ttc');
  const results = cases.map(entry => {
    if (entry.files.some(file => file.name.startsWith('application/'))) {
      const missing = [assets, font, join(outer, 'games/th13/thbgmogg.dat')].filter(path => !existsSync(path));
      if (missing.length) {
        console.error(entry.id, '缺少测试输入', ...missing);
        return {id: entry.id, passed: false, assertions: 0, evidence: missing};
      }
    }
    const movementOnly = entry.movementOnly && !existsSync(assets);
    const cwd = join(run, entry.id);
    mkdirSync(cwd);
    const binary = join(build, entry.binary + (process.platform === 'win32' ? '.exe' : ''));
    const start = Date.now();
    const result = spawnSync(binary, [], {
      windowsHide: true, cwd, timeout, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      env: {...process.env, TH13_CASE_FILTER: entry.tests.join(','), TH13_NATIVE_RUN_DIR: cwd,
        TH13_NATIVE_REPO_ROOT: outer, TH13_NATIVE_ASSET_ROOT: movementOnly ? '' : assets, TH13_NATIVE_FONT: font,
        TH13_NATIVE_REPLAY: openingReplay},
    });
    if (result.error) throw result.error;
    writeFileSync(join(cwd, 'output.log'), result.stdout + result.stderr);
    const {blocks, totalAssertions, complete, unassigned} = readBlocks(result.stdout, entry.tests);
    if (unassigned.length) console.error('未登记或重复的测试块', ...unassigned);
    const passed = result.status === 0 && complete;
    console.error(entry.id, passed ? 'PASS' : 'FAIL', totalAssertions, passed ? '' : cwd);
    const evidence = [binary, 'exit=' + result.status, 'elapsed_ms=' + (Date.now() - start),
      ...blocks.map(b => (b.failed ? 'not ok ' : 'ok ') + b.name + ' ' + b.assertions)];
    if (movementOnly) evidence.push('movement-fixture');
    if (!passed) evidence.push(cwd, result.stderr.slice(-400));
    return {id: entry.id, passed, assertions: totalAssertions, evidence};
  });

  mkdirSync(dirname(resolve(report)), {recursive: true});
  writeFileSync(report, JSON.stringify({
    schema: 'th13/mp-workflow-test/v1', layer: 'native', through, sourceDigest, skipped: 0, cases: results,
  }, null, 2) + '\n', {flag: 'wx'});
  return results.every(item => item.passed);
}

if (import.meta.main) {
  const plan = prepareNative(request('native', process.argv.slice(2)));
  buildNative(plan.target, plan.build, plan.jobs, ['multiplayer'], plan.sources);
  if (!executeNative(plan)) process.exitCode = 1;
}
