import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {assertSupportedBun} from '../host/lib/bun-environment.mjs';

export function missingTests(files, results, cases = []) {
  const missing = [];
  for (const file of files) {
    const tests = results.filter(result => resolve(result.name) === file)
      .flatMap(result => result.assertionResults);
    if (!tests.some(test => test.status === 'passed')) missing.push(file);
    for (const name of cases) {
      const selected = tests.filter(test => test.fullName.includes(name));
      if (!selected.length || selected.some(test => test.status !== 'passed')) missing.push(name);
    }
  }
  return missing;
}

function main() {
  assertSupportedBun();
  const {positionals:[project, ...files], values:{test:cases = []}} = parseArgs({
    options:{test:{type:'string', multiple:true, short:'t'}},
    allowPositionals:true,
  });
  if (!project || !files.length || (cases.length && files.length !== 1) || cases.some(name => !name.trim()))
    throw new Error('Expected a project and test files, or one file with -t for each required case');
  const report = resolve(tmpdir(), 'selected-' + randomUUID() + '.json');
  const args = ['--bun', 'run', 'vitest', 'run'];
  if (project === 'workspace') args.push('--config', 'vitest.workspace.config.ts');
  args.push('--project', project, ...files);
  if (cases.length) args.push('-t', cases.map(RegExp.escape).join('|'));
  args.push('--reporter=default', '--reporter=json', '--outputFile.json=' + report);
  try {
    const result = spawnSync(process.execPath, args, {stdio:'inherit'});
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
    const {testResults} = JSON.parse(readFileSync(report, 'utf8'));
    const missing = missingTests(files.map(file => resolve(file)), testResults, cases);
    if (missing.length) throw new Error('Required tests not run or skipped: ' + missing.join(', '));
    return 0;
  } finally {
    rmSync(report, {force:true});
  }
}

if (import.meta.main) process.exitCode = main();
