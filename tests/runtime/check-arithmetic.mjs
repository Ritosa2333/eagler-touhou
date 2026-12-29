// node tests/runtime/check-arithmetic.mjs th10-mp
// Set WASI_SDK_PATH to exercise wasm32 instead of the host compiler.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const port = process.argv[2];
if (!/^(?:th(?:08|10)(?:-mp)?|th20)$/.test(port)) throw Error('Expected th08, th08-mp, th10, th10-mp or th20');
const game = port.replace(/-mp$/, '');
const sdk = process.env.WASI_SDK_PATH;
const suffix = process.platform === 'win32' ? '.exe' : '';
const compiler = sdk ? join(sdk, 'bin', 'clang++' + suffix) : process.env.CXX || 'g++';
const cc = sdk ? join(sdk, 'bin', 'clang' + suffix) : process.env.CC || 'gcc';
const root = resolve(import.meta.dirname, '../..');
const title = join(root, 'ports', port);
const cpp = join(title, 'web/cpp');
const build = mkdtempSync(join(tmpdir(), port + '-arithmetic-'));
const softfloat = join(build, 'softfloat.o');
const flags = [...(sdk ? ['--target=wasm32-wasip1'] : []), '-O2', '-ffp-contract=off', '-fno-strict-aliasing'];
const run = (exe, args) => execFileSync(exe, args, {stdio:'inherit', windowsHide:true});
try {
  run(cc, [...flags, '-std=c11', '-DSOFTFLOAT_FAST_INT64', '-DINLINE_LEVEL=5',
    '-c', join(cpp, game === 'th10' ? 'rebuild' : '', 'third_party/softfloat.c'), '-o', softfloat]);
  for (const probe of game === 'th20' ? ['truncate-test'] : ['arithmetic-cases', 'truncate-test']) {
    const target = join(build, probe + (sdk ? '.wasm' : suffix));
    run(compiler, [...flags, '-std=c++17', '-DTEST_GAME=' + game,
      '-I' + join(root, 'common/include'), '-I' + join(cpp, 'game'),
      '-I' + join(title, 'portable'), '-I' + join(title, 'portable/numeric'),
      join(import.meta.dirname, probe + '.cpp'), ...(game === 'th20' ? [] : [join(cpp, 'game/Arithmetic.cpp')]), softfloat, '-o', target]);
    console.log(port, probe, sdk ? 'wasm32' : 'native');
    if (!sdk) run(target, []);
    else {
      const {WASI} = await import('node:wasi');
      const wasi = new WASI({version:'preview1', returnOnExit:true});
      const {instance} = await WebAssembly.instantiate(readFileSync(target), wasi.getImportObject());
      if (wasi.start(instance)) throw Error(port + ' arithmetic comparison failed');
    }
  }
} finally {
  rmSync(build, {recursive:true, force:true});
}
