import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {stat} from 'node:fs/promises';
import {discoverNodeTests} from '../testing/discovery.mjs';
import {nodeHostExecutable} from '../../launcher/lib/node-runtime.mjs';

export function nodeChecks(files, names = []) {
  return {executable: nodeHostExecutable(), args: [import.meta.filename, ...files, ...names.flatMap(name => ['-t', name])]};
}

// Select the source checkout through cwd for existing adapters and the explicit
// mode for shared checkouts. Test paths always start at the repository root.
export function runPortTests({directory, variant}, files, ...names) {
  const root = resolve(import.meta.dirname, '../..');
  const {executable, args} = nodeChecks(files.map(file => resolve(root, file)), names);
  execFileSync(executable, args, {
    cwd: resolve(root, directory), encoding: 'utf8', windowsHide: true,
    env: {...process.env, EAGLER_PORT_CHECK_VARIANT: variant, NODE_TEST_CONTEXT: undefined},
  });
}

if (import.meta.main) {
  const {run} = await import('node:test');
  const {spec} = await import('node:test/reporters');
  const {parseArgs} = await import('node:util');
  const {positionals, values} = parseArgs({allowPositionals: true,
    options: {test: {type: 'string', short: 't', multiple: true, default: []}}});
  const files = [];
  for (const input of positionals) {
    if (!(await stat(input)).isDirectory()) {
      files.push(resolve(input));
      continue;
    }
    const found = await discoverNodeTests(input);
    if (!found.length) throw new Error('No Node tests found in ' + input);
    files.push(...found.map(name => resolve(input, name)));
  }
  const missing = new Set(files);
  if (!files.length || missing.size !== files.length) throw new Error('Expected distinct test files');
  if (values.test.length && (files.length !== 1 || values.test.some(name => !name.trim())))
    throw new Error('Select non-empty names within a single test file');

  const pending = new Set(values.test);
  const testNamePatterns = values.test.map(name => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const stream = run({files, testNamePatterns: testNamePatterns.length ? testNamePatterns : undefined});
  // Node counts a parent test as passed even if every subtest was skipped.
  // Ordered start/result events give the current path, including describe suites.
  const path = [];
  let passedParents = 0;
  stream.on('test:start', ({name, nesting}) => {
    path.length = nesting;
    path.push(name);
  });
  function record({details, nesting, skip, todo}) {
    const skipped = skip !== undefined || todo !== undefined;
    if (!skipped && path.length > nesting + 1) {
      if (details.type === 'test' && !details.error) passedParents++;
      return;
    }
    if (details.type !== 'test' && !skipped) return;
    const name = path.slice(0, nesting + 1).join(' ');
    for (const part of values.test) {
      if (!name.includes(part)) continue;
      if (skipped) {
        console.error('Required test did not run: ' + name);
        process.exitCode = 1;
      } else if (!details.error) pending.delete(part);
    }
  }
  stream.on('test:pass', record);
  stream.on('test:fail', record);
  stream.on('test:summary', ({file, counts, success}) => {
    if (!success) process.exitCode = 1;
    if (file && counts.passed > passedParents) missing.delete(resolve(file));
    passedParents = 0;
  });
  stream.on('end', () => {
    for (const item of [...missing, ...pending]) {
      console.error('No passing test for ' + item);
      process.exitCode = 1;
    }
  });
  stream.compose(spec).pipe(process.stdout);
}
