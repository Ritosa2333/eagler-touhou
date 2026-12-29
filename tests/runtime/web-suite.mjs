// node tests/runtime/web-suite.mjs th11-mp cpp stage-transition
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {relative, resolve} from 'node:path';
import {webTarget} from './web-target.mjs';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';

const [port, suite, ...names] = process.argv.slice(2);
if (!port || !['cpp', 'sdl', 'browser', 'native'].includes(suite)) {
  throw new Error('Expected <port> <cpp|sdl|browser|native> [test names]');
}
const {web, fixtures} = webTarget(port.replace(/-mp$/, ''), port);
const directory = resolve(fixtures, suite);
const available = readdirSync(directory).filter(name => name.endsWith('.test.mjs')).sort();
const selected = names.length ? names.map(name => name.endsWith('.test.mjs') ? name : name + '.test.mjs') : available;
if (!selected.length) throw new Error(`No ${suite} tests found for ${port}`);
for (const file of selected) {
  if (!available.includes(file)) throw new Error(`Unknown ${suite} test for ${port}: ${file}`);
}
const files = selected.map(file => relative(web, resolve(directory, file)));
const {executable, args} = names.length ? nodeChecks(files) :
  {executable: process.execPath, args: ['--test', '--test-concurrency=1', ...files]};
const run = spawnSync(executable, args,
  {cwd: web, env: {...process.env, EAGLER_TEST_PORT: port}, stdio: 'inherit', windowsHide: true});
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
