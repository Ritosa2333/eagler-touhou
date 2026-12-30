// node tests/runtime/web-suite.mjs th11-mp cpp stage-transition
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {basename, relative, resolve} from 'node:path';
import {checkout, webTarget} from './web-target.mjs';
import {discoverNodeTests} from '../../tools/testing/discovery.mjs';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';

const [port, suite, ...names] = process.argv.slice(2);
const role = ['gameplay', 'render', 'resources', 'runtime', 'netplay', 'replay'].includes(suite);
if (!port || (!role && !['cpp', 'sdl', 'browser', 'native'].includes(suite))) {
  throw new Error('Expected <port> <cpp|sdl|browser|native|test role> [test names]');
}
const game = port.replace(/-mp$/, '');
const {web, fixtures} = webTarget(game, port);
const directory = role ? resolve(checkout, 'tests', suite, game) : resolve(fixtures, suite);
const available = role ? await discoverNodeTests(directory) :
  readdirSync(directory).filter(name => name.endsWith('.test.mjs')).sort();
const selected = names.length ? names.map(name => {
  const matches = available.filter(file => file === name || [file, basename(file)].some(
    path => path.replace(/[.-]test\.[cm]js$/, '') === name));
  if (matches.length !== 1) throw new Error(`Unknown ${suite} test for ${port}: ${name}`);
  return matches[0];
}) : available;
if (!selected.length) throw new Error(`No ${suite} tests found for ${port}`);
const cwd = role ? resolve(web, '..') : web;
const files = selected.map(file => relative(cwd, resolve(directory, file)));
const {executable, args} = names.length || role ? nodeChecks(files) :
  {executable: process.execPath, args: ['--test', '--test-concurrency=1', ...files]};
const run = spawnSync(executable, args,
  {cwd, env: {...process.env, EAGLER_TEST_PORT: port}, stdio: 'inherit', windowsHide: true});
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
