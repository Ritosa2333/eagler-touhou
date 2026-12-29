import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../../ports/th07');
const common = resolve(process.env.EAGLER_COMMON_ROOT ?? resolve(root, '../../common'));
const imgui = resolve(process.env.THPRAC_IMGUI_ROOT ?? resolve(common, 'third_party/imgui'));
const sdk = resolve(process.env.EMSDK ?? resolve(root, '../../toolchains/emsdk'));
const compiler = ['upstream', 'install'].map(p => resolve(sdk, p, 'emscripten/emcc.py')).find(existsSync);
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const env = {...process.env, EMSDK: sdk, EM_CONFIG: process.env.EM_CONFIG ?? resolve(sdk, '.emscripten'),
  EMCC_CORES: process.env.EMCC_CORES ?? '1'};
const options = {cwd: root, env, windowsHide: true, stdio: 'inherit'};

function outputDirectory(t) {
  assert(compiler, 'Set EMSDK to the pinned Emscripten SDK');
  const out = mkdtempSync(resolve(tmpdir(), 'th07-practice-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  return out;
}

test('TH07 practice pointer controls desktop and mobile ImGui', t => {
  const out = outputDirectory(t);
  const output = resolve(out, 'check.cjs');
  // Compile with the SDL port to provision its headers. Link only FreeType:
  // this fixture supplies SDL window services and must not link duplicate SDL APIs.
  const object=resolve(out,'pointer.o');
  const flags=['-O1','-std=c++20','-DTH_ENABLE_THPRAC','-DIMGUI_DISABLE_WIN32_FUNCTIONS','-include','cstdint','-Wno-nontrivial-memcall',
   '-I'+imgui,'-I'+resolve(root,'src'),'-I'+resolve(common,'include')];
  execFileSync(python,[compiler,...flags,'--use-port=sdl3_ttf','-c',resolve(import.meta.dirname,'practice-pointer-regression.cpp'),'-o',object],options);
  execFileSync(python,[compiler,...flags,'-sUSE_FREETYPE=1','-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-sALLOW_MEMORY_GROWTH=1',
   object,...['imgui.cpp','imgui_draw.cpp','imgui_tables.cpp','imgui_widgets.cpp','imgui_freetype.cpp'].map(n=>resolve(imgui,n)),'-o',output],options);
  execFileSync(process.execPath,[output],options);
});

test('TH07 practice menu hotkeys and game input routing', t => {
  const out = outputDirectory(t);
  execFileSync(python, [compiler,
    resolve(import.meta.dirname, 'th07-purple-menu.cpp'),
    ...['imgui.cpp', 'imgui_draw.cpp', 'imgui_widgets.cpp', 'imgui_tables.cpp', 'imgui_freetype.cpp'].map(file => resolve(imgui, file)),
    '-I' + resolve(root, 'src'), '-I' + resolve(common, 'include'), '-I' + imgui, '-DIMGUI_DISABLE_WIN32_FUNCTIONS', '-DTH_ENABLE_THPRAC',
    '--use-port=sdl3_ttf', '-include', 'cstdint', '-Wno-nontrivial-memcall', '-O1', '-std=c++17', '-sDEFAULT_TO_CXX=1',
    '-sALLOW_MEMORY_GROWTH=1', '-sENVIRONMENT=node', '-o', resolve(out, 'menu.cjs')],
    options);
  execFileSync(process.execPath, [resolve(out, 'menu.cjs')], options);

  const shell = readFileSync(resolve(root, 'resources/shell.html'), 'utf8');
  const expression = shell.slice(shell.indexOf('const thpracKeyboardBitForEvent = event => {') + 'const thpracKeyboardBitForEvent = '.length,
    shell.indexOf('const keyboardBitForEvent =')).trim().replace(/;$/, '');
  const map = Function('return (' + expression + ')')();
  for (const [code, key, keyCode, bit] of [['F12','f12',123,9], ['KeyU','u',85,10], ['F8','f8',119,11], ['Tab','tab',9,8]]) {
    for (const event of [{code}, {key}, {keyCode}]) assert.equal(map(event), 1 << bit, JSON.stringify(event));
  }
  const owner = readFileSync(resolve(root, 'src/PracticeRuntime.cpp'), 'utf8');
  for (const [scan, bit] of [['F12',9], ['U',10], ['F8',11]]) assert(owner.includes(`case SDL_SCANCODE_${scan}: bit = ${bit}; break;`));
  const enemy = readFileSync(resolve(root, 'src/EnemyManager.cpp'), 'utf8');
  assert(/if \(!PracticeRuntime::OverlayEnemyInvincible\(\)\)\s+enemy->life -= damage;\s+enemy->lastDamage = damage;/.test(enemy));
  console.log('TH07 F12/U/F8/Tab bridge and native enemy subtraction source boundary PASS');
  execFileSync(python, [compiler, resolve(import.meta.dirname, 'th07-purple-input.cpp'),
    '-I' + resolve(root, 'src'), '-I' + resolve(common, 'include'), '-O1', '-std=c++17', '-sDEFAULT_TO_CXX=1', '-sENVIRONMENT=node',
    '-o', resolve(out, 'input.cjs')], options);
  execFileSync(process.execPath, [resolve(out, 'input.cjs')], options);
  const controller = readFileSync(resolve(root, 'src/Controller.cpp'), 'utf8');
  const guiInput = readFileSync(resolve(root, 'src/ThpracImGui.cpp'), 'utf8').replaceAll('\r\n', '\n');
  assert(guiInput.includes('if (sampled)\n        g_GameHeldButtons = buttons;'));
  for (const [key, button] of [[37,'LEFT'],[38,'UP'],[39,'RIGHT'],[40,'DOWN'],[90,'SHOOT'],[16,'FOCUS']])
    assert(guiInput.includes(`io.KeysDown[${key}] = (g_GameHeldButtons & TH_BUTTON_${button}) != 0;`));
  assert(guiInput.includes('io.NavInputs[ImGuiNavInput_Activate] = 0.0f;'));
  assert(controller.indexOf('buttons = PracticeRuntime::FilterGameplayInput(buttons);') > controller.indexOf('buttons |= Touch::GetButtonBits();'));
  assert(owner.includes('g_GameManager.globals->livesRemaining < 1.0f'));
  const player = readFileSync(resolve(root, 'src/Player.cpp'), 'utf8');
  assert(/globals->livesRemaining <= 0 &&\s+!PracticeRuntime::OverlayInfiniteLives\(\)/.test(player));
  console.log('TH07 merged input placement and purple no-continue life owner source boundary PASS');
});

test('TH07 portable Replay decode and transactional stage patches', t => {
  const out = outputDirectory(t);
  const run=(name,sources,extra=[])=>{
   const target=resolve(out,name+'.cjs');
   execFileSync(python,[compiler,...sources.map(file=>resolve(root,file)),
    '-I'+resolve(root,'portable/include'),'-I'+resolve(root,'portable/generated'),'-I'+resolve(root,'src'),
    '-O1','-std=c++17','-sDEFAULT_TO_CXX=1','-sENVIRONMENT=node','-sALLOW_MEMORY_GROWTH=1',
    ...extra,'-o',target],options);
   execFileSync(process.execPath,[target],options);
  };
  run('session',['portable/tests/session_test.cpp','portable/src/session.cpp']);
  run('transaction',['portable/tests/ecl_patch_test.cpp','portable/src/ecl_patch.cpp']);
  run('stage1',['portable/tests/th07_patch_test.cpp','portable/src/th07/patches.cpp','portable/src/ecl_patch.cpp']);
  console.log('TH07 legacy Replay decode, CRC/expected-byte/transaction failure and stage1 patch tests PASS');
  if(process.env.TH07_RETAIL_DAT){
   run('retail-ecl',[resolve(import.meta.dirname,'th07-purple-ecl.cpp'),'src/pbg4/Lzss.cpp','portable/src/session.cpp','portable/src/ecl_patch.cpp'],
    ['--use-port=sdl3','--embed-file',resolve(process.env.TH07_RETAIL_DAT)+'@/fixture.dat','-sINITIAL_MEMORY=67108864',
     "-sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=['$stringToNewUTF8']"]);
  }else console.log('Retail ECL gate NOT RUN: set TH07_RETAIL_DAT to original th07.dat (not localized DATA)');
});
