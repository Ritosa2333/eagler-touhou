import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

// An unresolved Promise alone does not keep a CLI process alive. Require the
// complete scenario report even when the runner exits with status zero.
for (const [runner, count] of [
  ['pause-owner/check', 22],
  ['pause-callback/check', 41],
  ['pause-callback/controller-owner-actions', 8],
  ['menu-audio-gate/check', 12],
  ['menu-audio-gate/waiting-entry', 3],
  ['menu-audio-gate/blocked-resume', 2],
  ['menu-audio-gate/composition', 2],
]) {
  test(runner + ' finishes all menu callbacks', () => {
    const child = spawnSync(process.execPath, [runner + '.cjs'], {
      cwd: import.meta.dirname, encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const report = JSON.parse(child.stdout.trimEnd().split(/\r?\n/).at(-1));
    assert.equal(report.total ?? report.cases, count);
    assert.equal(report.passed, runner === 'pause-callback/check' ? count : true);
  });
}
