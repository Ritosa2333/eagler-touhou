import {execFileSync} from 'node:child_process';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {describeCoreInputs} from '../../ports/th128/tools/build-runtime.mjs';
import {projectCoopCore} from '../../ports/th128-mp/tools/project-coop-core.mjs';
import {isolateGitFixture} from '../../tools/testing/git-fixture.mjs';

test('th128 co-op rewards the last hit on death and phase change, with one effect per frozen point', async t => {
  t.after(isolateGitFixture());
  const native = resolve(import.meta.dirname, '../../ports/th128-mp/native');
  const {stage} = projectCoopCore(describeCoreInputs(), tmpdir());
  t.after(() => rm(stage, {recursive: true, force: true}));
  const program = join(stage, process.platform === 'win32' ? 'drops.exe' : 'drops');
  const units = ['StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules',
    'EnemyDropRules', 'EnemyBulletCallbackRules', 'BulletRules', 'BulletManager',
    'BulletExtension4', 'BulletExtension256', 'Extension1048576', 'ShotEnemyCollisionRules',
    'ItemHost', 'ItemRules', 'PlayerShotMotion', 'CancellationEffects'];
  execFileSync(process.env.CXX || 'g++', ['-std=c++20', '-Isrc', '-I' + native,
    join(import.meta.dirname, 'enemy-drops.cpp'), 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp',
    'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp',
    ...units.map(unit => 'src/game/' + unit + '.cpp'), '-o', program], {cwd: stage});
  execFileSync(program, [], {cwd: stage});
});
