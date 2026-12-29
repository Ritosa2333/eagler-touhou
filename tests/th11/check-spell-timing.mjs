import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {WASI} from 'node:wasi';

const sdk = process.env.WASI_SDK_PATH || process.env.WASI_SDK_ROOT;
if (!sdk) throw Error('Set WASI_SDK_PATH or WASI_SDK_ROOT');
const compiler = resolve(sdk, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
const game = resolve(import.meta.dirname, '../../ports/th11-mp/web/cpp/game');
const out = mkdtempSync(resolve(tmpdir(), 'th11-mp-spell-timing-'));
try {
    const wasm = resolve(out, 'spell-timing.wasm');
    execFileSync(compiler, [
        '-O2', '-std=c++17', '-Wall', '-Wextra', '-Werror', '-DTH11_MULTIPLAYER=1',
        '-I' + game, resolve(game, 'SpellTiming.cpp'), resolve(import.meta.dirname, 'spell-timing-test.cpp'),
        '-o', wasm,
    ], {stdio:'inherit'});
    const wasi = new WASI({version:'preview1', args:[], env:{}, returnOnExit:true});
    const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {wasi_snapshot_preview1:wasi.wasiImport});
    if (wasi.start(instance) !== 0) throw Error('TH11 spell timing regression failed');
} finally {
    rmSync(out, {recursive:true, force:true});
}
