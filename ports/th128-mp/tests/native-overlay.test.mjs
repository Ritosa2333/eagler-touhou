import assert from 'node:assert/strict';
import {cp, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

const normal = resolve(import.meta.dirname, '../../th128');
const native = resolve(import.meta.dirname, '../native');
const compiler = process.env.CXX || 'g++';

function run(command, args, cwd) {
  const result = spawnSync(command, args, {cwd, encoding: 'utf8', windowsHide: true});
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
}

test('cooperative core with the current ordinary sources', async t => {
  const stage = await mkdtemp(join(tmpdir(), 'th128-overlay-'));
  t.after(() => rm(stage, {recursive: true, force: true}));
  await cp(join(normal, 'src'), join(stage, 'src'), {recursive: true});
  run('git', ['-c', 'core.autocrlf=false', 'apply', '--ignore-space-change', '--whitespace=nowarn',
    join(native, 'world-coop.patch')], stage);
  const flags = ['-std=c++20', '-ffp-contract=off', '-Isrc', '-I' + native, '-I' + join(normal, 'tests')];
  function check(name, files) {
    const exe = join(stage, name + (process.platform === 'win32' ? '.exe' : ''));
    run(compiler, [...flags, ...files, '-o', exe], stage);
    run(exe, [], stage);
  }

  await t.test('runtime and HUD compile', () => {
    run(compiler, [...flags, '-fsyntax-only', 'src/runtime/WorldExports.cpp', 'src/game/PerfectHud.cpp'], stage);
  });
  await t.test('ordinary random vectors', () => check('random', [join(normal, 'tests/native/random.cpp')]));
  await t.test('ordinary enemy movement vectors', () => check('enemy', [
    join(normal, 'tests/native/enemy-rules.cpp'), 'src/game/EnemyRules.cpp']));
  await t.test('ordinary freeze accounting vectors', () => check('area', [
    join(normal, 'tests/native/freeze-accounting.cpp'), 'src/game/FreezeAccounting.cpp']));
  await t.test('cooperative hit window and freeze cap', () => check('player', [
    join(import.meta.dirname, 'coop-player-rules.cpp'), 'src/game/PlayerHitRules.cpp', 'src/game/FreezeRules.cpp']));
  await t.test('cooperative boss thresholds', () => check('boss', [join(import.meta.dirname, 'coop-boss-health.cpp')]));
  await t.test('ice upgrades drops once on death and on phase change', () => {
    const game = ['StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules', 'EnemyDropRules',
      'BulletRules', 'BulletManager', 'ShotEnemyCollisionRules', 'BulletExtension4', 'BulletExtension256',
      'Extension1048576', 'EnemyBulletCallbackRules', 'LaserLineHost', 'StageSettlementHost', 'StageTransitionHost',
      'RouteHandoffRules', 'StageControl', 'StageSessionIdentity'];
    check('drops', [join(import.meta.dirname, 'coop-stage-drops.cpp'), ...game.map(file => 'src/game/' + file + '.cpp'),
      'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp']);
  });
});
