import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {describeCoreInputs} from '../../../ports/th128/tools/build-runtime.mjs';
import {compilerArguments} from '../../../tools/build/compiler-arguments.mjs';

export const root = resolve(import.meta.dirname, '../../../ports/th128');
export const research = join(import.meta.dirname, 'research');
export const warnings = ['-Wall', '-Wextra', '-Werror'];
export const ubsan = ['-fsanitize=undefined', '-fno-sanitize-recover=all'];
export const rawFiles = ['-sNODERAWFS=1', '-sALLOW_MEMORY_GROWTH=1'];

const game = names => names.map(name => 'src/game/' + name + '.cpp');
const animation = ['src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'];
const manager = game(['BulletManager', 'BulletRules', 'BulletExtension4', 'BulletExtension256', 'Extension1048576']);

export const stageSources = [
  ...manager, ...animation, 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp',
  ...game(['StageWorld', 'EnemyRandomMovement', 'EnemyRules', 'EnemyPhaseRules', 'EnemyDropRules',
    'EnemyBulletCallbackRules', 'ShotEnemyCollisionRules', 'ItemHost', 'ItemRules', 'PlayerShotMotion',
    'CancellationEffects', 'LaserLineHost', 'StageTransitionHost', 'StageSettlementHost', 'StageControl', 'RouteHandoffRules']),
];

export const bulletSources = [
  ...manager, ...animation,
  ...game(['BulletUpdateHost', 'BulletTickRules', 'BulletVisuals', 'BulletCollisionRules', 'GrazeRules',
    'BulletExtension1', 'BulletExtension16', 'BulletExtension64', 'BulletExtension800000', 'BulletExtension8192',
    'Extension16384', 'Extension512', 'Extension4096']),
];

let scratch;
export function temporary(name) {
  if (!scratch) {
    scratch = mkdtempSync(join(tmpdir(), 'th128-regression-'));
    process.once('exit', () => rmSync(scratch, {recursive: true, force: true}));
  }
  return join(scratch, name);
}

export function assets(variant = 'ja') {
  const catalog = JSON.parse(readFileSync(join(root, 'local/catalog.json'), 'utf8'));
  return dirname(resolve(root, 'local', catalog.variants[variant].manifest));
}

export function bits(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeFloatLE(value);
  return bytes.readUInt32LE();
}

export function readReport(name, probe, directory = join(root, 'local/research')) {
  const report = JSON.parse(readFileSync(join(directory, name), 'utf8'));
  if (probe) {
    const digest = createHash('sha256').update(readFileSync(join(research, probe))).digest('hex');
    assert.equal(digest, report.generatorSha256, `Regenerate ${name} with ${probe}`);
  }
  return report;
}

export function profileBytes(type) {
  const profile = JSON.parse(readFileSync(join(assets(), 'animations', 'bullet-type' + type + '-profile.json'), 'utf8'));
  const file = temporary('type' + type + '.bin');
  writeFileSync(file, Buffer.from(profile.hex, 'hex'));
  return file;
}

export function iceMasks() {
  const masks = JSON.parse(readFileSync(join(assets(), 'animations/ice-masks.json'), 'utf8'));
  const file = temporary('ice-masks.bin');
  writeFileSync(file, Buffer.concat(masks.profiles.map(profile => Buffer.from(profile.hex, 'hex'))));
  return file;
}

// A few scenarios include WorldExports.cpp to drive private state in the full
// translation unit. Link its peers from the same manifest as the shipped core.
export function coreSources(exclude) {
  return [...describeCoreInputs().translationUnits.filter(source => source !== exclude),
    '--js-library', 'tools/sound-identity-library.js'];
}

const options = {cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024};
let sequence = 0;

export function compileWasm(sources, flags = [], output = temporary('program-' + ++sequence + '.cjs')) {
  const requested = process.env.TH128_EMCC ??
    (process.env.EMSDK && join(process.env.EMSDK, 'upstream/emscripten/em++.py'));
  if (!requested) throw new Error('Set EMSDK or TH128_EMCC to the Emscripten SDK for th128.');
  const compiler = basename(requested) === 'emcc.py' ? join(dirname(requested), 'em++.py') : requested;
  const python = process.env.TH128_PYTHON ?? process.env.EMSDK_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const env = {
    ...process.env,
    EM_CONFIG: process.env.EM_CONFIG ?? resolve(dirname(compiler), '../../.emscripten'),
    EMSDK_PYTHON: python,
    PYTHONUTF8: '1',
    EMCC_CORES: process.env.EMCC_CORES ?? '2',
    BINARYEN_CORES: process.env.BINARYEN_CORES ?? '2',
  };
  // Keep the existing game diagnostics visible while treating other warnings as errors.
  const stageWarnings = sources.includes('src/game/StageWorld.cpp')
    ? ['-Wno-error=logical-op-parentheses', '-Wno-error=sign-compare'] : [];
  const args = [...sources, '-Isrc', '-std=c++20', '-O1', '-UNDEBUG', '-fno-fast-math',
    '-ffp-contract=off', '-sSTACK_SIZE=2097152', '-sENVIRONMENT=node', '-sEXIT_RUNTIME=1',
    ...flags, ...stageWarnings, '-o', output];
  execFileSync(python, [resolve(compiler), ...compilerArguments(args, {compiler, output: dirname(output)})],
    {...options, env, timeout: 900000});
  return output;
}

export function runWasm(program, args = [], input = '') {
  return execFileSync(process.execPath, [program, ...args], {...options, input, timeout: 180000});
}
