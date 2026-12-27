import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {inspectInputs, layout, root, sourceIdentity, targets} from '../../tools/ports/inputs.mjs';

const coreSuites = ['anm', 'ecl', 'replay', 'items', 'audio'];
const nativeSuites = [...coreSuites, 'ui', 'score', 'combat', 'bomb', 'e2e'];
const schema = 'th13/gate-results/v1';

function selection() {
  const {values} = parseArgs({options: {
    variant: {type: 'string', multiple: true}, group: {type: 'string', default: 'native'},
    jobs: {type: 'string', default: '6'}, only: {type: 'string'}, out: {type: 'string'},
    compare: {type: 'string'}, prepare: {type: 'boolean'},
  }});
  const {variant: modes, group, prepare, out} = values;
  if (modes?.length !== 1 || !['normal', 'multiplayer'].includes(modes[0]))
    throw Error('请指定一个 --variant normal 或 --variant multiplayer');
  const variant = modes[0];
  const [target] = targets({game: 'th13', variant});
  const port = basename(target.directory);
  if (realpathSync('.') !== realpathSync(resolve(root, target.directory)))
    throw Error('工作目录与所选目标不符，应在 ' + target.directory + ' 运行');
  if (!['native', 'js', 'all', 'browser'].includes(group)) throw Error('未知套件组 ' + group);
  const jobs = Number(values.jobs);
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw Error('--jobs 必须是正整数');
  const file = variant === 'normal' ? 'baseline_th13.json' : 'baseline_th13_mp.json';
  const comparison = values.compare ?? (prepare ? join(root, layout.repositories.th13Baseline, file) : null);
  const baseline = comparison == null ? null : JSON.parse(readFileSync(comparison, 'utf8'));
  if (comparison != null && (baseline?.schema !== schema || baseline.port !== port || !Array.isArray(baseline.suites)))
    throw Error('基线不属于本次目标 ' + port);
  const names = group === 'browser' ? ['browser'] : [];
  if (group === 'native' || group === 'all') {
    names.push(...nativeSuites);
    if (variant === 'multiplayer') names.push('contracts', 'multiplayer');
  }
  if (group === 'js' || group === 'all') names.push('js');
  const selected = values.only?.split(',') ?? names;
  if (selected.some(name => !names.includes(name)) || new Set(selected).size !== selected.length)
    throw Error('--only 包含重复项或不属于本次目标的套件');
  const parent = out ? dirname(resolve(out)) : resolve(root, '../artifacts/gate', port);
  mkdirSync(parent, {recursive: true});
  const directory = out ? resolve(out) : mkdtempSync(join(parent, group + '-'));
  if (out) mkdirSync(directory);
  return {target, port, group, jobs, baseline, selected, directory, prepare};
}

function prepareBuild(variant) {
  const node = (...args) => execFileSync(process.execPath, args, {stdio: 'inherit'});
  node('tools/format.mjs', '--check');
  node('portable/build-harness.mjs');
  if (variant === 'normal') {
    const digest = (...args) => node('tools/regression-digest.mjs', '--check', ...args);
    digest();
    digest('--draws');
    digest('--draws', '--draws-stages', 'all');
  }
  node('portable/build.mjs');
}

function scripts(dir) {
  return readdirSync(dir).filter(file => file.endsWith('.test.mjs')).map(file => join(dir, file));
}

function buildCore({selected, directory, jobs}) {
  const groups = selected.filter(name => coreSuites.includes(name));
  const suites = new Map(groups.map(name => [name, []]));
  if (!groups.length) return suites;

  const build = join(directory, 'native');
  const run = args => execFileSync('cmake', args, {stdio: 'inherit', windowsHide: true});
  run(['-S', '.', '-B', build, '-G', 'Ninja', '-DBUILD_TESTING=ON', '-DEAGLER_BUILD_SDL_HOST=OFF',
    '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON', '-DTH13_TEST_GROUPS=' + groups.join(';')]);
  run(['--build', build, '--parallel', String(jobs)]);
  const inventory = execFileSync('ctest', ['--test-dir', build, '--show-only=json-v1'], {windowsHide: true});
  for (const {name, command, properties} of JSON.parse(inventory).tests) {
    const [suite] = properties.find(item => item.name === 'LABELS').value;
    if (!command?.length || !suites.has(suite)) throw Error('未找到对应测试程序 ' + name);
    suites.get(suite).push({name, argv: command});
  }
  for (const [suite, tests] of suites) {
    if (!tests.length) throw Error('没有可运行的测试程序 ' + suite);
  }
  return suites;
}

async function command(name, {target, directory}) {
  if (name === 'multiplayer') {
    const {requiredNativeCases} = await import(pathToFileURL(resolve('tests/multiplayer/lib/native-runner.mjs')));
    const through = 'M9', scope = 'cumulative';
    const file = join(directory, 'multiplayer-report.json');
    const sourceDigest = sourceIdentity(inspectInputs(target).inputFiles);
    const cases = {file, sourceDigest, through, ids: requiredNativeCases({through, scope})};
    return {name, cases, argv: ['bash', 'tests/multiplayer/run-native.sh', '--through', through,
      '--scope', scope, '--source-digest', sourceDigest, '--report', file]};
  }
  if (name === 'js' || name === 'browser') {
    const args = [process.execPath, '--test', '--test-reporter=tap'];
    if (name === 'browser') args.push('--test-concurrency=4');
    const files = name === 'browser' ? scripts('web/tests/sdl')
      : scripts('tests').filter(file => basename(file) !== 'ui.test.mjs');
    if (name === 'js') {
      if (existsSync('tests/contracts')) files.push(...scripts('tests/contracts'));
      if (target.variant === 'normal') files.push('web/tests/sdl/shell-replay-channel.test.mjs');
    }
    if (!files.length) throw Error('没有可运行的套件 ' + name);
    return {name, argv: [...args, ...files]};
  }
  return {name, argv: ['bash', 'tests/' + name + '/run.sh']};
}

export function readTap(text) {
  const passed = [], failed = [], skipped = [];
  let assertions = 0;
  for (const line of text.split(/\r?\n/)) {
    const match = /^(not )?ok(?: \d+)? - (.+?)(?:\s+# (SKIP|TODO)\b.*)?$/i.exec(line);
    if (match) (match[3] ? skipped : match[1] ? failed : passed).push(match[2].trim());
    const count = /^# assertions: (\d+)$/.exec(line);
    if (count) assertions += Number(count[1]);
  }
  return {passed, failed, skipped, assertions};
}

export function readCases({file, through, sourceDigest, ids}) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  if (report.schema !== 'th13/mp-workflow-test/v1' || report.layer !== 'native' || report.through !== through ||
      report.sourceDigest !== sourceDigest || report.skipped !== 0 || !Array.isArray(report.cases))
    throw Error('多人报告的来源或执行范围不符');
  const remaining = new Set(ids);
  const passed = [], failed = [];
  let assertions = 0;
  for (const item of report.cases) {
    if (!remaining.delete(item.id) || typeof item.passed !== 'boolean' || !Number.isSafeInteger(item.assertions) ||
        item.assertions < 0 || (item.passed && !item.assertions)) throw Error('多人报告用例无效 ' + item.id);
    (item.passed ? passed : failed).push(item.id);
    assertions += item.assertions;
  }
  if (remaining.size) throw Error('未执行 ' + [...remaining].join(', '));
  return {passed, failed, skipped: [], assertions};
}

function runProgram({name, argv, cases}, directory, options = {}) {
  return new Promise(done => {
    const startedAt = Date.now();
    const [program, ...args] = argv;
    const child = spawn(program, args, {...options, detached: process.platform !== 'win32', windowsHide: true});
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    let error;
    child.on('error', cause => { error = cause.message; });
    const timer = setTimeout(() => {
      error = '执行超时';
      if (process.platform !== 'win32') {
        try { process.kill(-child.pid, 'SIGKILL'); return; } catch {}
      }
      child.kill('SIGKILL');
    }, 3 * 60 * 60 * 1000);
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      const output = Buffer.concat(stdout);
      const log = join(directory, name + '.log');
      writeFileSync(log, Buffer.concat([output, ...stderr]));
      let counts = {passed: [], failed: [], skipped: [], assertions: 0};
      try {
        counts = cases ? readCases(cases) : readTap(output.toString('utf8'));
      } catch (cause) {
        error ??= cause.message;
      }
      if (!counts.passed.length && !counts.failed.length) error ??= '未取得可核对的用例结果';
      if (signal || (exitCode !== 0 && (exitCode !== 1 || !counts.failed.length))) error ??= signal ?? '退出码 ' + exitCode;
      done({name, argv, exitCode, signal, seconds: (Date.now() - startedAt) / 1000, log, error, ...counts});
    });
  });
}

async function runSuite(suite, directory) {
  if (!suite.programs) return runProgram(suite, directory);
  const results = [];
  const env = {...process.env, TH13_CASE_FILTER: '', TH13_TEST_EVIDENCE_DIR: join(directory, 'evidence')};
  for (const program of suite.programs) {
    results.push(await runProgram(program, directory, {cwd: dirname(root), env}));
  }
  const broken = results.find(program => program.error);
  return {
    name: suite.name, programs: results, log: broken?.log, error: broken?.error,
    passed: results.flatMap(program => program.passed), failed: results.flatMap(program => program.failed),
    skipped: results.flatMap(program => program.skipped),
    assertions: results.reduce((n, program) => n + program.assertions, 0),
    seconds: results.reduce((n, program) => n + program.seconds, 0),
  };
}

async function main() {
  const options = selection();
  const {target, port, group, directory, jobs, baseline, selected} = options;
  if (options.prepare) prepareBuild(target.variant);
  const startedAt = new Date().toISOString();
  const core = buildCore(options);
  const suites = await Promise.all(selected.map(name =>
    core.has(name) ? {name, programs: core.get(name)} : command(name, options)));
  const results = [];
  let next = 0;
  await Promise.all(Array.from({length: Math.min(jobs, suites.length)}, async () => {
    while (next < suites.length) {
      const index = next++;
      console.log('[gate] 开始 ' + suites[index].name);
      const result = await runSuite(suites[index], directory);
      results[index] = result;
      const {name, passed, failed, skipped, error} = result;
      console.log(name, '通过', passed.length, '失败', failed.length, '跳过', skipped.length);
      if (error) console.error(error, result.log);
    }
  }));
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8', windowsHide: true});
  const report = {schema, port, group, commit: commit.status === 0 ? commit.stdout.trim() : null,
    startedAt, finishedAt: new Date().toISOString(), suites: results};
  const path = join(directory, 'results.json');
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  console.log('[gate] 结果 | ' + path);
  for (const suite of results) {
    const previous = baseline?.suites.find(item => item.name === suite.name);
    if (suite.error) process.exitCode = 1;
    for (const name of suite.failed) {
      if (previous?.failed.includes(name)) continue;
      console.error('失败', suite.name, name);
      process.exitCode = 1;
    }
    for (const name of previous?.failed ?? []) {
      if (suite.passed.includes(name)) console.log('修复', suite.name, name);
    }
  }
}

if (import.meta.main) await main();
