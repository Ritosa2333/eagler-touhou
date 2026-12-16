import {execFileSync, spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {printingRuntimeInputs, headerInputs, printRuntimeInputs} from '../../../tools/build/runtime-inputs.mjs';
const python = process.env.TH_PYTHON || process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const script = resolve(import.meta.dirname, 'build_boot.py');
if (printingRuntimeInputs) {
  const root = resolve(import.meta.dirname, '..');
  const {sources, headers, directories, flags} = JSON.parse(
    execFileSync(python, ['-X', 'utf8', script, '--print-inputs'], {encoding: 'utf8'}));
  await printRuntimeInputs({workspace: root, root, sources, flags,
    headers: [...headers, ...headerInputs(...directories)]});
}
const sdk = process.env.TH143_EMSDK || process.env.EMSDK;
if (!sdk) throw Error('Set EMSDK or use the shared build-runtime.mjs --emsdk option');
await import('./prepare-shell.mjs');
await import('./build-audio.mjs');
await new Promise((yes, no) => {
  const p = spawn(python, ['-X', 'utf8', script], {stdio: 'inherit', windowsHide: true, env: {...process.env, TH143_EMSDK: sdk}});
  p.on('error', no); p.on('exit', code => code === 0 ? yes() : no(Error('TH143 build failed: ' + code)));
});
await import('./package-runtime.mjs');
