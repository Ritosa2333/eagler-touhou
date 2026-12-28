import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {isolateGitFixture} from '../../tools/testing/git-fixture.mjs';

test('Git fixtures write only their own config and index, then restore the caller', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'git-fixture-'));
  const outside = join(cwd, 'caller');
  mkdirSync(outside);
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const original = process.env;
  t.after(() => { process.env = original; });
  const caller = {GIT_CONFIG: join(outside, 'config'), GIT_INDEX_FILE: join(outside, 'index')};
  process.env = Object.fromEntries(Object.entries(original).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(process.env, caller);

  const restore = isolateGitFixture();
  const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8', windowsHide: true}).trim();
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('read-tree', '--empty');
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(existsSync(join(cwd, '.git/index')));
  assert.equal(git('config', '--local', 'user.name'), 'Fixture');
  restore();
  for (const [key, value] of Object.entries(caller)) assert.equal(process.env[key], value);
});
