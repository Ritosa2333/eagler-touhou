import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {commonRoot} from './common-root.mjs';

const root = resolve(import.meta.dirname, '..');
const out = mkdtempSync(resolve(tmpdir(), 'th08-check-'));
const bound = resolve(process.env.TH08_BOUND || resolve(root, 'build/bound'));
const purple = resolve(commonRoot, 'third_party/thprac/thprac/src/thprac');
const game = resolve(root, 'web/cpp/game');
const hooks = resolve(root, '../../tools/cpp-hooks');
const cxx = process.env.CXX || 'clang++';
const includes = [game, hooks, purple, resolve(commonRoot, 'include'), resolve(commonRoot, 'third_party/imgui'),
  resolve(purple,'../3rdParties/rapidjson/include'), resolve(purple,'../3rdParties/rapidcsv'),
  ...['web/cpp', 'web/cpp/sdl', 'web/cpp/platform', 'portable/sdl', 'desktop', 'portable/input', 'portable'].map(p => resolve(root,p))];
if (process.env.SDL3_INCLUDE_DIR) includes.push(process.env.SDL3_INCLUDE_DIR);
const flags = ['-std=c++20', '-fno-access-control', '-ffunction-sections', '-fdata-sections',
  '-fsigned-char', '-fno-strict-aliasing', '-ffp-contract=off', '-DTHPRAC_PORTABLE=1', '-DTH_NATIVE_PLATFORM=1',
  '-DTH_SDL3=1', '-DTH_ENABLE_THCRAP=1', '-DIMGUI_DISABLE_WIN32_FUNCTIONS', '-DIMGUI_IMPL_OPENGL_ES3',
  '-DNOMINMAX', '-DWIN32_LEAN_AND_MEAN', ...includes.map(p => '-I'+p)];
const run = (cmd, args) => execFileSync(cmd, args, {stdio:'inherit',cwd:out});
const cases = {
  config: ['check-th08-thprac.cpp'],
  replay: ['check-th08-replay-export.cpp','ReplayFile','ReplayExport','ReplayRecording','ReplayStream','Lzss','Arithmetic','ProgramVersion','Rng'],
  ecl: ['check-th08-purple-ecl.cpp','EclProgram'],
  score: ['check-th08-purple-score.cpp','bound/SpellHistory'],
  graphics: ['check-th08-purple-graphics.cpp','bound/GraphicsMath','GameMath','Arithmetic'],
  input: ['check-th08-purple-input.cpp','thprac_utils','thprac_launcher_cfg'],
  hitbox: ['check-th08-purple-hitbox.cpp'],
  history: ['check-th08-purple-history.cpp'],
  rsqrt: ['check-th08-purple-rsqrt.cpp'],
  speed: ['check-th08-purple-speed.cpp'],
};
try {
  const selection = process.argv.slice(2);
  const selected = selection.length ? selection : Object.keys(cases);
  const shared = ['thprac_games','thprac_games_hooks','thprac_locale_def','thprac_version'];
  const compiled = new Map();
  function compile(unit) {
    if (compiled.has(unit)) return compiled.get(unit);
    const source = unit.startsWith('bound/') ? resolve(bound,unit.slice(6)+'.cpp')
      : resolve(unit.startsWith('thprac_') ? purple : game,unit+'.cpp');
    if (!existsSync(source)) throw Error('Missing '+source+'. Set TH08_BOUND to the native CMake bound directory.');
    const object = resolve(out,unit.replace('/','_')+'.o');
    run(cxx,[...flags,'-c',source,'-o',object]);
    compiled.set(unit,object);
    return object;
  }
  run(process.env.CC || 'clang',['-DSOFTFLOAT_FAST_INT64','-DINLINE_LEVEL=5','-c',resolve(root,'web/cpp/third_party/softfloat.c'),'-o','softfloat.o']);
  for (const name of selected) {
    const [test,...deps] = cases[name];
    const executable = resolve(out,name);
    run(cxx,[...flags,resolve(import.meta.dirname,test),...[...deps,...shared].map(compile),'softfloat.o',
      ...(name === 'input' ? ['-lSDL3'] : []),
      process.platform === 'darwin' ? '-Wl,-dead_strip' : '-Wl,--gc-sections','-o',executable]);
    run(executable,[]);
    console.log('TH08 '+name+' passed');
  }
} finally {
  rmSync(out,{recursive:true,force:true});
}
