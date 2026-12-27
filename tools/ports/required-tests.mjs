import {resolve} from 'node:path';
import {nodeHostExecutable} from '../../launcher/lib/node-runtime.mjs';

export function nodeChecks(files, names = []) {
  return {executable: nodeHostExecutable(), args: [import.meta.filename, ...files, ...names.flatMap(name => ['-t', name])]};
}

if (import.meta.main) {
  const {run} = await import('node:test');
  const {spec} = await import('node:test/reporters');
  const {parseArgs} = await import('node:util');
  const {positionals, values} = parseArgs({allowPositionals: true,
    options: {test: {type: 'string', short: 't', multiple: true, default: []}}});
  const files = positionals.map(file => resolve(file));
  const missing = new Set(files);
  if (!files.length || missing.size !== files.length) throw new Error('Expected distinct test files');
  if (values.test.length && (files.length !== 1 || values.test.some(name => !name.trim())))
    throw new Error('Select non-empty names within a single test file');

  const pending = new Set(values.test);
  const testNamePatterns = values.test.map(name => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const stream = run({files, testNamePatterns: testNamePatterns.length ? testNamePatterns : undefined});
  stream.on('test:pass', ({name, details, skip, todo}) => {
    if (details.type !== 'test') return;
    for (const part of values.test) {
      if (!name.includes(part)) continue;
      if (skip || todo) {
        console.error('Required test did not run: ' + name);
        process.exitCode = 1;
      } else pending.delete(part);
    }
  });
  stream.on('test:summary', ({file, counts, success}) => {
    if (!success) process.exitCode = 1;
    if (file && counts.passed) missing.delete(resolve(file));
  });
  stream.on('end', () => {
    for (const item of [...missing, ...pending]) {
      console.error('No passing test for ' + item);
      process.exitCode = 1;
    }
  });
  stream.compose(spec).pipe(process.stdout);
}
