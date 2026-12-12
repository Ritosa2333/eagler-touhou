import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {printingRuntimeInputs, headerInputs, printRuntimeInputs} from '../../../tools/build/runtime-inputs.mjs';
if (printingRuntimeInputs) {
  const root = resolve(import.meta.dirname, '..');
  await printRuntimeInputs({workspace: root, root,
    sources: ['cpp/core/BootRuntime.cpp', 'cpp/core/ThpracUi.cpp', ...['imgui.cpp','imgui_draw.cpp','imgui_widgets.cpp','imgui_tables.cpp','imgui_freetype.cpp'].map(name => 'cpp/third_party/imgui/' + name)],
    headers: [...headerInputs(resolve(root, 'cpp')), resolve(root, 'tools/build_boot.py')],
    flags: ['-O2','-std=c++17','-sUSE_FREETYPE=1','-sDEFAULT_TO_CXX=1','--no-entry','-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=web','-sALLOW_MEMORY_GROWTH=1','-sFILESYSTEM=0','-sSTACK_SIZE=1048576','-sSTACK_OVERFLOW_CHECK=2'],
  });
}
const sdk = process.env.TH143_EMSDK || process.env.EMSDK;
if (!sdk) throw Error('Set EMSDK or use the shared build-runtime.mjs --emsdk option');
const python = process.env.TH_PYTHON || process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
await import('./prepare-shell.mjs');
await import('./build-audio.mjs');
await new Promise((yes, no) => {
  const p = spawn(python, ['-X', 'utf8', resolve(import.meta.dirname, 'build_boot.py')], {stdio: 'inherit', windowsHide: true, env: {...process.env, TH143_EMSDK: sdk}});
  p.on('error', no); p.on('exit', code => code === 0 ? yes() : no(Error('TH143 build failed: ' + code)));
});
await import('./package-runtime.mjs');
