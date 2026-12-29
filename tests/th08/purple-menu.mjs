// Activate Emscripten, then run node --test tests/th08/purple-menu.mjs.
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';

test('TH08 legacy ImGui menu balances both stacks across live play and replay', t => {
  const sdk = process.env.EMSDK;
  assert.ok(sdk, 'Set EMSDK to an installed Emscripten SDK');
  const emcc = ['upstream', 'install'].map(name => resolve(sdk, name, 'emscripten/emcc.py')).find(existsSync);
  assert.ok(emcc, 'Cannot find emcc.py in EMSDK');
  const common = process.env.EAGLER_COMMON_ROOT ?? resolve(import.meta.dirname, '../../common');
  const imgui = resolve(common, 'third_party/imgui');
  const cwd = mkdtempSync(resolve(tmpdir(), 'th08-menu-'));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  const output = resolve(cwd, 'menu.js');
  const env = {...process.env, EM_CONFIG: process.env.EM_CONFIG ?? resolve(sdk, '.emscripten')};
  execFileSync(process.env.TH_PYTHON ?? 'python', [emcc, resolve(import.meta.dirname, 'purple-menu-test.cpp'),
    ...['imgui', 'imgui_draw', 'imgui_tables', 'imgui_widgets', 'imgui_freetype'].map(name => resolve(imgui, name + '.cpp')),
    '-I' + imgui, '-DIMGUI_DISABLE_WIN32_FUNCTIONS', '--use-port=sdl3_ttf', '-O1', '-std=c++17',
    '-UNDEBUG', '-sDEFAULT_TO_CXX=1', '-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=1048576',
    '-sENVIRONMENT=node', '-o', output], {cwd, env, windowsHide:true, stdio:'inherit'});
  execFileSync(process.execPath, [output], {cwd, env, windowsHide:true, stdio:'inherit'});
  const broken = spawnSync(process.execPath, [output, '--reproduce-old-pop'], {
    cwd, env, windowsHide:true, encoding:'utf8',
  });
  assert.ifError(broken.error);
  assert.notEqual(broken.status, 0, 'An unmatched EndDisabled must fail');
  assert.match(broken.stderr, /Assertion failed|assertion failed|Assertion.*failed/);
});
