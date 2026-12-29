import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WASI} from 'node:wasi';
import {runNativeCpp} from '../../../launcher/tests/support/native-cpp.mjs';
import {port} from '../../th17/web/target.mjs';

const input = join(import.meta.dirname, 'check-frame-cadence.cpp');
const include = join(port, 'portable');
if (process.env.TH17_WASI_CXX) {
  const directory = await mkdtemp(join(tmpdir(), 'th17-cadence-'));
  try {
    const path = join(directory, 'clock.wasm');
    execFileSync(process.env.TH17_WASI_CXX, [
      '--target=wasm32-wasip1', '-O2', '-std=c++17', '-I', include, input, '-o', path,
    ], {windowsHide:true});
    const wasi = new WASI({version:'preview1', args:[], env:{}, returnOnExit:true});
    const {instance} = await WebAssembly.instantiate(await readFile(path), {wasi_snapshot_preview1:wasi.wasiImport});
    if (wasi.start(instance) !== 0) throw Error('TH17 cadence verification failed');
  } finally {
    await rm(directory, {recursive:true, force:true});
  }
} else {
  await runNativeCpp(await readFile(input, 'utf8'), {includes:[include]});
}
console.log(JSON.stringify({passed:true, game:'th17', logicHz:60, jitter:true, pauseClearsDebt:true}));
