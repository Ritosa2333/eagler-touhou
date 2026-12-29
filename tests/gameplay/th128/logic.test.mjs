// By default run the current production code on the host. Set TH128_EMCC to
// the activated SDK's emcc.py to exercise the same cases on Wasm in Node.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {after, test} from 'node:test';
import {gameArchive} from '../../th128/archive.mjs';
import {checkPlans} from './stage/route-plans.mjs';

const src = resolve(import.meta.dirname, '../../../ports/th128/src');
const out = mkdtempSync(join(tmpdir(), 'th128-logic-'));
after(() => rmSync(out, {recursive: true, force: true}));
const emcc = process.env.TH128_EMCC;
const python = process.env.TH128_PYTHON || process.env.EMSDK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const flags = ['-std=c++20', '-UNDEBUG', '-I' + src, '-fexceptions', '-fno-fast-math', '-ffp-contract=off'];
if (emcc) flags.push('-fsanitize=undefined', '-fno-sanitize-recover=all');
const options = {cwd: out, windowsHide: true, timeout: 240_000, stdio: 'inherit'};
const objects = new Map();
function compile(...args) {
  if (emcc) execFileSync(python, [resolve(emcc), ...flags, ...args], options);
  else execFileSync(process.env.CXX || 'g++', [...flags, ...args], options);
}
function object(name) {
  if (!objects.has(name)) {
    const output = join(out, objects.size + '.o');
    compile('-c', join(src, name + '.cpp'), '-o', output);
    objects.set(name, output);
  }
  return objects.get(name);
}
function run(name, units, input = '', args = []) {
  const binary = join(out, name.split('/').at(-1) + (emcc ? '.cjs' : process.platform === 'win32' ? '.exe' : ''));
  const wasm = ['-sENVIRONMENT=node', '-sEXIT_RUNTIME=1', '-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=4194304'];
  if (args.length) wasm.push('-sNODERAWFS=1');
  compile(join(import.meta.dirname, name + '.cpp'), ...units.map(object), ...(emcc ? wasm : []), '-o', binary);
  return execFileSync(emcc ? process.execPath : binary, emcc ? [binary, ...args] : args,
    {cwd:out, windowsHide:true, timeout:60_000, encoding:'utf8', input});
}

const game = (...names) => names.map(name => 'game/' + name);
const vm = ['ecl/EclProgram', 'ecl/EclVm'];
const world = [
  ...vm, 'animation/AnmLogic', 'animation/AnmScene',
  ...game('StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules',
    'EnemyDropRules', 'EnemyBulletCallbackRules', 'BulletRules', 'BulletManager',
    'BulletExtension4', 'BulletExtension256', 'Extension1048576', 'ShotEnemyCollisionRules',
    'ItemHost', 'ItemRules', 'PlayerShotMotion', 'CancellationEffects', 'LaserLineHost',
    'StageSettlementHost', 'StageTransitionHost', 'RouteHandoffRules', 'StageControl'),
];
const fire = game('PlayerFireHost', 'PlayerFireRules', 'FreezeRules', 'PlayerRules');
const extension = game('BulletExtension16', 'BulletRules');
for (const [name, units, expected] of [
  ['ecl/random', [], /native RNG vectors/],
  ['ecl/difficulty-delay', vm],
  ['ecl/ecl-host-hold', vm, /retains nativePC\/time/],
  ['ecl/ecl-emitter-511', world, /MBoss1At3 offset408 opcode511\(4,3\) typed copy passed/],
  ['ecl/ecl-global-9946', world, /actual st_a1_2 MainSub03 offset152 -9946 count boundary passed/],
  ['ecl/ecl-global-9979', world, /PASS actual opcode45 main writes/],
  ['ecl/ecl-host-domain', world, /PASS original host-miss domain is explicit, range-bounded and does not replace registered callbacks/],
  ['ecl/ecl-sound416', world, /actual416 ECL sound/],
  ['enemy/enemy-bullet-callback-rules', game('EnemyBulletCallbackRules'), /PASS enemy bullet callback selector2\/0 typed rules/],
  ['enemy/enemy301-mode11', game('EnemyRules'), /END -130 160/],
  ['enemy/enemy301-mode11-world', world, /PASS mode11 StageWorld 240\/60\/mirrored/],
  ['enemy/enemy312-world', world, /actual312 owning world/],
  ['bullets/extension16-mode1-angle3', extension, /PASS extension16 C1\/D3 snapshot-angle, sound order, Z preserve and old C0\/2 cases/],
  ['bullets/mboss-extension16', extension, /actual MBoss type16 mode0 initialization and boundary passed/],
  ['stage/message-external-wait', game('MessageHost'), /external wait/],
  ['player/player-death-host', game('PlayerDeathHost', 'PlayerDeathRules')],
  ['player/player-fire-host', fire, /real Z tap\/hold\/release/],
  ['player/player-fire-preflight', fire, /PASS player fire preflight legacy\/deny/],
  ['enemy/spell-world', world, /real437\/423/],
  ['stage/stage-transition-owner', [], /pre-Boss MSG0/],
]) {
  test(name, () => {
    const text = run(name, units);
    if (expected) assert.match(text, expected);
  });
}
test('stage/route-handoff-rules', () => {
  checkPlans(input => run('stage/route-handoff-rules', game('RouteHandoffRules'), input));
});
if (process.env.TH128_TEST_ARCHIVE) {
  test('shot-level-notice updates all sixteen level labels with the original animation', () => {
    writeFileSync(join(out, 'pl00.anm'), gameArchive().read('pl00.anm'));
    run('player/shot-level-notice', ['animation/AnmLogic', 'animation/AnmScene',
      ...game('SpellVisuals', 'PlayerShotBirthRules')], '', ['pl00.anm']);
  });
}
