import {execFileSync} from 'node:child_process';
import {cp, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {isolateGitFixture} from '../../tools/testing/git-fixture.mjs';

test('th128 co-op emits enemy drops and executes the authored continuation once', async t => {
  t.after(isolateGitFixture());
  const ports = resolve(import.meta.dirname, '../../ports');
  const native = join(ports, 'th128-mp/native');
  const stage = await mkdtemp(join(tmpdir(), 'th128-drops-'));
  try {
    await cp(join(ports, 'th128/src'), join(stage, 'src'), {recursive: true});
    execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--ignore-space-change',
      '--whitespace=nowarn', join(native, 'world-coop.patch')], {cwd: stage});
    const program = join(stage, process.platform === 'win32' ? 'drops.exe' : 'drops');
    const units = ['StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules',
      'EnemyDropRules', 'EnemyBulletCallbackRules', 'BulletRules', 'BulletManager',
      'BulletExtension4', 'BulletExtension256', 'Extension1048576', 'ShotEnemyCollisionRules'];
    execFileSync(process.env.CXX || 'g++', ['-std=c++20', '-Isrc', '-I' + native,
      join(import.meta.dirname, 'enemy-drops.cpp'), 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp',
      ...units.map(unit => 'src/game/' + unit + '.cpp'), '-o', program], {cwd: stage});
    execFileSync(program, [], {cwd: stage});
  } finally {
    await rm(stage, {recursive: true, force: true});
  }
});
