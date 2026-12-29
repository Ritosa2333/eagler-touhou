import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {describeCoreInputs} from '../../../ports/th128/tools/build-runtime.mjs';
import {projectCoopCore} from '../../../ports/th128-mp/tools/project-coop-core.mjs';
import {isolateGitFixture} from '../../../tools/testing/git-fixture.mjs';

const native = resolve(import.meta.dirname, '../../../ports/th128-mp/native');

test('cooperative phase HP scales only the active segment, including odd and boundary values', async t => {
  const stage = await mkdtemp(join(tmpdir(), 'th128-boss-'));
  t.after(() => rm(stage, {recursive:true, force:true}));
  const program = join(stage, process.platform === 'win32' ? 'boss.exe' : 'boss');
  execFileSync(process.env.CXX || 'g++', ['-std=c++20', '-UNDEBUG', '-I' + native,
    join(import.meta.dirname, 'coop-boss-health.cpp'), '-o', program], {stdio:'inherit'});
  execFileSync(program, [], {cwd:stage, stdio:'inherit'});
});

test('cooperative overlay compiles against the current ordinary core', async t => {
  t.after(isolateGitFixture());
  const {stage, patchedUnits} = projectCoopCore(describeCoreInputs(), tmpdir());
  t.after(() => rm(stage, {recursive: true, force: true}));
  for (const file of ['src/runtime/WorldExports.cpp', 'src/game/PerfectHud.cpp']) {
    assert.ok(patchedUnits.includes(file), file);
    execFileSync(process.env.CXX || 'g++', ['-std=c++20', '-fsyntax-only', file,
      '-Isrc', '-I' + native], {cwd: stage, stdio: 'inherit'});
  }
});
