import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { WASI } from 'node:wasi';

const root = resolve(import.meta.dirname, '../..');
const common = join(root, 'common');
const sources = [
  'PlayerFrame', 'PlayerMotion', 'PlayerCollision', 'ShotManager', 'ShotSchedule', 'DamageArea',
  'Movement', 'GameEconomy', 'ShtResource', 'AnmManager', 'AnmVm', 'AnmPresentation',
  'AnmInterpreter', 'AnmGeometry', 'GraphicsMath', 'Interpolation', 'Replay', 'ReplayRecorder',
  'Lzss', 'ResourceCrypt',
];

for (const port of ['th11', 'th11-mp']) {
  test(`${port} Reimu C unlimited drag, collisions and touch replay versions`, async () => {
    assert.ok(process.env.WASI_SDK_ROOT, 'Set WASI_SDK_ROOT to the WASI SDK 34 installation');
    const compiler = join(process.env.WASI_SDK_ROOT, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
    const directory = join(root, 'ports', port);
    const game = join(directory, 'web/cpp/game');
    const files = sources.map(name => join(game, name + '.cpp'));
    const flags = ['--target=wasm32-wasip1', '-std=c++17', '-O1', '-ffp-contract=off', '-fno-rtti', '-fno-exceptions',
      '-I' + join(common, 'include'), '-I' + game, '-I' + join(directory, 'portable/input'), '-Wl,-z,stack-size=2097152'];
    if (port === 'th11-mp') {
      const multiplayer = join(directory, 'web/cpp/multiplayer');
      flags.push('-DTH11_MULTIPLAYER=1', '-I' + multiplayer);
      files.push(join(game, 'AnmRollback.cpp'), join(multiplayer, 'InputLanes.cpp'),
        join(common, 'core/netplay/NetplayProtocol.cpp'), join(common, 'core/netplay/RollbackJournal.cpp'));
    }
    const temp = mkdtempSync(join(tmpdir(), 'th11-touch-'));
    try {
      const wasm = join(temp, 'touch.wasm');
      execFileSync(compiler, [...flags, ...files, join(root, 'tools/testing/th11-reimu-c-touch.cpp'), '-o', wasm]);
      const wasi = new WASI({ version: 'preview1', returnOnExit: true });
      const { instance } = await WebAssembly.instantiate(readFileSync(wasm), { wasi_snapshot_preview1: wasi.wasiImport });
      assert.equal(wasi.start(instance), 0);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
}
