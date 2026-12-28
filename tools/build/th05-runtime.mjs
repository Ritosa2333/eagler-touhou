// The two th05 source trees share the Windows source conversion and browser ABI.
// Their entry points supply only the mode-specific files and exports.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import {createObjectCompiler} from './object-compiler.mjs';
import {embeddedInputs, headerInputs, printRuntimeInputs} from './runtime-inputs.mjs';

const excluded = new Set([
  'Game/Game.cpp', 'gameLib/Window/GameWindow.cpp', 'gameLib/Graphic/GLContext.cpp', 'gameLib/Input/KeyInputDI.cpp',
  'gameLib/PMDPlayer/PMDPlayer.cpp', 'gameLib/SE/SoundEffect.cpp', 'gameLib/Graphic/PC98Font.cpp',
  'gameLib/CommonFunction/CommonFunctionSystem.cpp',
]);
const browser = ['directory-keyboard.mjs', 'keyboard-owners.mjs', 'keyboard-input-bridge.mjs', 'direct-input-bridge.mjs'];
const diagnostics = [
  'th05_native_stage_matrix', 'th05_native_laser_probe', 'th05_native_stage_start', 'th05_native_background_probe',
  'th05_native_pause_state', 'th05_native_draw_probe', 'th05_native_effect_probe', 'th05_native_demo_start', 'th05_native_demo_info',
];
const functions = [
  'malloc', 'free', 'th05_pointer', 'th05_pointer_cancel', 'th05_mobile_state', 'th05_tick', 'th05_display_fps',
  'th05_graphics_stat', 'th05_initialize', 'th05_present', 'th05_replay_save', 'th05_replay_validate', 'th05_viewer',
  'th05_input_scene', 'th05_draw', 'th05_language_configure', 'th05_codepage', 'th05_practice_label',
  'th05_practice_configure', 'th05_practice_enabled', 'th05_practice_tool', 'th05_player_x', 'th05_player_y',
  'th05_touch_motion', 'th05_replay_open', 'th05_replay_frame', 'th05_replay_stage', 'th05_step', 'th05_frame_seconds',
  'th05_alive', 'th05_scene', 'th05_ticks', 'th05_key', 'th05_clear', 'th05_focus', 'th05_options', 'th05_mouse',
  'th05_shutdown', 'th05_save',
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const walk = path => readdirSync(path, {withFileTypes: true}).flatMap(entry =>
  entry.isDirectory() ? walk(resolve(path, entry.name)) : [resolve(path, entry.name)]);

export async function buildTh05Runtime(root, multiplayer) {
  const local = name => resolve(root, name);
  const name = path => relative(root, path).replaceAll('\\', '/');
  const commonRoot = resolve(process.env.EAGLER_COMMON_ROOT ?? local('../../common'));
  const common = path => resolve(commonRoot, path);
  const diagnostic = process.env.TH05_BROWSER_TESTS === '1';
  const out = local(process.env.TH05_OUTPUT ?? (diagnostic ? 'artifacts/test-runtime' : 'artifacts/runtime'));
  const web = local('web');
  const host = walk(web);
  const sources = ['Game', 'gameLib', 'portable'].flatMap(dir => walk(local(dir)))
    .filter(path => path.endsWith('.cpp') && !excluded.has(name(path)));
  const shared = multiplayer ? multiplayer.units.map(common) : [];
  sources.push(...shared);
  if (diagnostic) sources.push(local('tests/BrowserNativeTests.cpp'));
  sources.push(...['imgui', 'imgui_draw', 'imgui_tables', 'imgui_widgets'].map(id => local('third_party/imgui/' + id + '.cpp')));

  const headers = headerInputs(...['Game', 'gameLib', 'portable', 'third_party/imgui'].map(local));
  const raw = [...sources.filter(path => !shared.includes(path)), ...headers];
  // A removed header must not remain visible to a later build. Reuse the same
  // paths for edits, and separate trees when the set of staged files changes.
  const stage = resolve(out, 'source', hash(JSON.stringify(raw.map(name))).slice(0, 16));
  const staged = file => resolve(stage, name(file));
  const fromStage = path => relative(stage, path).replaceAll('\\', '/') || '.';
  const flags = [
    ...(diagnostic && !multiplayer ? ['-DTH05_BROWSER_TESTS'] : []),
    '-O2', '-g0', '-std=c++17', '-fexceptions', '-fno-strict-aliasing', '-ffp-contract=off', '-Wno-writable-strings',
    '-Wno-nontrivial-memcall', '-Wno-microsoft-extra-qualification', '-DIMGUI_DISABLE_WIN32_FUNCTIONS',
    '-DIMGUI_DISABLE_WIN32_DEFAULT_IME_FUNCTIONS',
    ...[stage, resolve(stage, 'portable/shims'), resolve(stage, 'third_party/imgui'), common('include'),
      ...(multiplayer ? [resolve(stage, 'portable')] : [])].map(path => '-I' + fromStage(path)),
    '-include', 'portable/Platform.hpp',
  ];
  const checks = ['scripts/generate-locales.py', ...(multiplayer?.checks ?? [])].map(local);
  const converter = resolve(import.meta.dirname, 'th05-source.py');
  const declared = [
    ...headers, ...embeddedInputs([...sources, ...headers], root, readFileSync, common('include')).files,
    ...host, ...browser.map(file => common('browser/' + file)), ...checks, converter, import.meta.filename,
    ...['runtime-inputs', 'object-compiler', 'compiler-arguments', 'source-object', 'source-dependencies']
      .map(file => resolve(import.meta.dirname, file + '.mjs')),
    ...['portable/locales.json', 'scripts/build-eagler.mjs', 'scripts/generate-audio-layout.mjs',
      '../../launcher/lib/th05-audio-layout.mjs', ...(multiplayer?.resources ?? [])].map(local),
    ...['original', 'akyu', 'sfx', 'music-room'].map(id => local('resources/audio/' + id + '.json')),
  ];
  await printRuntimeInputs({workspace: root, root, sources, headers: declared, flags});
  if (process.argv.includes('--print-inputs-json')) {
    console.log(JSON.stringify({sources: sources.map(name), headers: declared.filter(p => /\.(?:h|hpp|inc|inl)$/.test(p)).map(name), flags}));
    return;
  }

  const sdk = process.env.EMSDK ?? local('../../../th08/tools/emsdk');
  const emcc = ['upstream/emscripten/emcc.py', 'install/emscripten/emcc.py'].map(file => resolve(sdk, file)).find(existsSync);
  if (!emcc) throw Error('Set EMSDK to an installed Emscripten SDK');
  const python = process.env.TH_PYTHON ?? 'python';
  const env = {...process.env, EM_CONFIG: process.env.EM_CONFIG ?? resolve(sdk, '.emscripten'), EMSDK: sdk};
  const options = {cwd: root, env, windowsHide: true, stdio: 'inherit'};
  rmSync(resolve(out, 'build.json'), {force: true});
  // Keep the checkout and staging directory out of __FILE__ in the shipped Wasm.
  mkdirSync(stage, {recursive: true});
  const compiler = createObjectCompiler({
    workspace: root, cwd: stage, commonRoot, command: [python, emcc], env, responseDirectory: out,
    objects: resolve(out, 'objects'), headers, sources, inputs: [...sources, ...declared], generated: raw.map(staged),
  });
  for (const check of checks) execFileSync(python, [check, '--check'], options);
  execFileSync(process.execPath, [local('scripts/generate-audio-layout.mjs'), '--check'], options);
  execFileSync(python, [converter, '--out', stage], {...options,
    input: JSON.stringify(raw.map(name)), stdio: ['pipe', 'inherit', 'inherit']});

  const jobs = Math.max(1, Math.min(12, Number.parseInt(process.env.TH_BUILD_JOBS, 10) || 4));
  const units = sources.map(path => shared.includes(path) ? path : staged(path));
  const objects = await compiler.compileAll(units.map(fromStage), flags, jobs);
  const exports = [
    ...(multiplayer?.exports ?? []), ...(diagnostic ? [...(multiplayer?.diagnostics ?? []), ...diagnostics] : []),
    ...(multiplayer?.coop ?? []), ...functions,
  ];
  const sourceFiles = await compiler.link([
    ...flags, ...objects, ...(diagnostic && multiplayer ? ['--profiling-funcs'] : []), '--no-entry', '-sDEFAULT_TO_CXX=1',
    '-sDISABLE_EXCEPTION_CATCHING=0', '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web', '-sALLOW_MEMORY_GROWTH=1',
    '-sINITIAL_MEMORY=67108864', '-sSTACK_SIZE=2097152', '-sMAX_WEBGL_VERSION=1', '-sFILESYSTEM=1', '-lidbfs.js',
    '-sEXPORTED_FUNCTIONS=' + exports.map(n => '_' + n).join(','), '-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8',
    '-sASSERTIONS=1', '-sEXIT_RUNTIME=0', '-o', resolve(out, 'th05.mjs'),
  ]);

  for (const path of host) {
    const dest = resolve(out, relative(web, path));
    mkdirSync(dirname(dest), {recursive: true});
    copyFileSync(path, dest);
  }
  for (const file of browser) copyFileSync(common('browser/' + file), resolve(out, file));
  const identity = {game: 'th05', protocol: 'eagler-touhou/1'};
  const mode = {
    ...(multiplayer ? {variant: 'multiplayer'} : {}),
    features: {thprac: !multiplayer, languages: true, focusHitbox: true},
  };
  const write = (file, data) => writeFileSync(resolve(out, file), JSON.stringify(data, null, 2) + '\n');
  write('manifest.json', {...identity, version: '1.0.0', architecture: 'uth05win-native-cpp', ...mode});
  const names = [...host.map(path => relative(web, path).replaceAll('\\', '/')), 'th05.mjs', 'th05.wasm', ...browser, 'manifest.json'];
  const files = Object.fromEntries(names.map(file => {
    const bytes = readFileSync(resolve(out, file));
    return [file, {bytes: bytes.length, sha256: hash(bytes)}];
  }));
  write('runtime-files.json', {schema: 'eagler-touhou/runtime-directory/1', files});
  write('build.json', {...identity, kind: 'uth05win-cpp-gles2', builtAt: new Date().toISOString(),
    diagnostic, ...mode, sources: sources.map(name), sourceFiles, sha256: files['th05.wasm'].sha256});
  console.log('Built ' + resolve(out, 'th05.html'));
}
