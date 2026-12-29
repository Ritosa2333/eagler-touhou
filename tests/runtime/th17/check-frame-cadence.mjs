import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WASI} from 'node:wasi';
import {runNativeCpp} from '../../../launcher/tests/support/native-cpp.mjs';
import {multiplayer, port, repo} from '../../th17/web/target.mjs';

const input = join(import.meta.dirname, 'check-frame-cadence.cpp');
const includes = [join(port, 'portable'), join(repo, 'common/include')];
const flags = multiplayer ? ['-DTH17_MULTIPLAYER=1'] : [];
if (process.env.TH17_WASI_CXX) {
  const directory = await mkdtemp(join(tmpdir(), 'th17-cadence-'));
  try {
    const path = join(directory, 'clock.wasm');
    execFileSync(process.env.TH17_WASI_CXX, [
      '--target=wasm32-wasip1', '-O2', '-std=c++17', ...includes.flatMap(dir => ['-I', dir]), ...flags, input, '-o', path,
    ], {windowsHide:true});
    const wasi = new WASI({version:'preview1', args:[], env:{}, returnOnExit:true});
    const {instance} = await WebAssembly.instantiate(await readFile(path), {wasi_snapshot_preview1:wasi.wasiImport});
    if (wasi.start(instance) !== 0) throw Error('TH17 cadence verification failed');
  } finally {
    await rm(directory, {recursive:true, force:true});
  }
} else {
  const mode = multiplayer ? '#define TH17_MULTIPLAYER 1\n' : '';
  await runNativeCpp(mode + await readFile(input, 'utf8'), {includes});
}
console.log(JSON.stringify({passed:true, game:'th17', logicHz:60, jitter:true, pauseClearsDebt:true}));
