import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {describeCoreInputs} from '../../th128/tools/build-runtime.mjs';
import {normal, patchPath, project, readSources} from '../tools/coop-source.mjs';

const native = resolve(import.meta.dirname, '../native');
const compiler = process.env.CXX || 'g++';

function run(command, args, cwd) {
  const result = spawnSync(command, args, {cwd, encoding: 'utf8', windowsHide: true});
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
}

test('cooperative core with the current ordinary sources', async t => {
  const output = await mkdtemp(join(tmpdir(), 'th128-overlay-'));
  t.after(() => rm(output, {recursive: true, force: true}));
  const stage = process.env.TH128_MP_EDIT || output;
  if (stage === output) project(stage, readSources(normal), await readFile(patchPath));
  const flags = ['-std=c++20', '-ffp-contract=off', '-Isrc', '-I' + native, '-I' + join(normal, 'tests')];
  const compiled = new Set();
  function check(name, files) {
    for (const file of files) compiled.add(file);
    const exe = join(output, name + (process.platform === 'win32' ? '.exe' : ''));
    run(compiler, [...flags, ...files, '-o', exe], stage);
    run(exe, [], stage);
  }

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
  const units = process.env.TH128_MP_EDIT ? describeCoreInputs().translationUnits :
    ['src/runtime/WorldExports.cpp', 'src/game/PerfectHud.cpp'];
  await t.test('compile remaining native sources', () => {
    run(compiler, [...flags, '-fsyntax-only', ...units.filter(file => !compiled.has(file))], stage);
  });
});
