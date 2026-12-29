import test from 'node:test';
import {runNativeCpp} from '../../../th128/native.mjs';
import {projectedCore} from './projected-core.mjs';

test('th128 co-op rewards the last hit on death and phase change, with one effect per frozen point', t => {
  const units = ['StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules',
    'EnemyDropRules', 'EnemyBulletCallbackRules', 'BulletRules', 'BulletManager',
    'BulletExtension4', 'BulletExtension256', 'Extension1048576', 'ShotEnemyCollisionRules',
    'ItemHost', 'ItemRules', 'PlayerShotMotion', 'CancellationEffects'];
  runNativeCpp([new URL('enemy-drops.cpp', import.meta.url), 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp',
    'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp',
    ...units.map(unit => 'src/game/' + unit + '.cpp')], projectedCore(t));
});
