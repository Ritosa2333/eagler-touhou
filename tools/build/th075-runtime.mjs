// The two source owners share the release baseline and shell format. The
// entry point selects the owner before accepting a mode or touching its output.
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {installRuntime} from './install-runtime.mjs';
import {createObjectCompiler, objectCompilerInputs} from './object-compiler.mjs';
import {embeddedInputs, headerInputs, printRuntimeInputs} from './runtime-inputs.mjs';
import {inspectSdlRuntime} from '../../common/contracts/sdl-runtime-identity.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const walk = path => readdirSync(path, {withFileTypes: true}).flatMap(item =>
  item.isDirectory() ? walk(resolve(path, item.name)) : [resolve(path, item.name)]);
const hooks = [
  '_malloc', '_free', '_th075_initialize', '_th075_error', '_th075_frame', '_th075_phase', '_th075_scene',
  '_th075_tick', '_th075_key', '_th075_keys_clear', '_th075_loop_pause', '_th075_touch_controls', '_th075_touch_stick',
  '_th075_validate_file', '_th075_save_scores', '_th075_save_replay', '_th075_return_title', '_th075_pause',
  '_th075_resume', '_th075_restart',
];

function locations(workspace, mode) {
  const multiplayer = mode === 'multiplayer';
  if (process.argv.includes('--multiplayer') !== multiplayer) throw Error('Wrong th075 build variant for ' + workspace);
  const common = resolve(process.env.EAGLER_COMMON_ROOT || resolve(workspace, '../../common'));
  const built = resolve(process.env.EAGLER_RUNTIME_BUILD_DIR ||
    resolve(workspace, multiplayer ? 'web/artifacts/sdl3-multiplayer' : 'web/artifacts/sdl3'));
  return {multiplayer, common, built};
}

function verifyAcceptance(workspace, path, eagler) {
  const acceptance = readJson(path);
  if (!acceptance.completeGame) throw Error('Complete native/browser acceptance before building the production release.');
  // Platform adapters are checked against this build. Keep the original game baseline frozen.
  for (const [file, expected] of Object.entries({...acceptance.sourceHashes, ...acceptance.headerHashes})) {
    if (eagler && (file.startsWith('th075_web/cpp/sdl/') || /^th075_web\/cpp\/game\/TextRaster\.(?:cpp|hpp)$/.test(file))) continue;
    const actual = sha(readFileSync(resolve(workspace, file.replace(/^th075_web\//, 'web/'))));
    if (actual !== expected) throw Error('Source changed after acceptance: ' + file);
  }
}

export async function buildTh075Runtime(workspace, mode, probes) {
  const {multiplayer, common, built} = locations(workspace, mode);
  const relativeName = file => relative(workspace, file).replaceAll('\\', '/');
  const root = resolve(workspace, 'web');
  const release = process.argv.includes('--release');
  const eagler = process.argv.includes('--eagler');
  if (probes && release) throw Error('A release build cannot include probes');
  const acceptancePath = resolve(root, 'reference/release-acceptance.json');
  if (release) verifyAcceptance(workspace, acceptancePath, eagler);

  const sources = [...walk(resolve(root, 'cpp')).filter(path => path.endsWith('.cpp')),
    resolve(workspace, 'portable/sdl/Renderer.cpp')];
  const headers = [...headerInputs(resolve(root, 'cpp'), resolve(workspace, 'portable/sdl')),
    resolve(workspace, 'portable/input/KeyboardMap.inc')];
  const flags = [
    '-I' + relativeName(resolve(common, 'include')), ...(multiplayer ? ['-DTH075_MULTIPLAYER=1', '-Iweb/cpp'] : []),
    '-O2', '-g0', '-std=c++17', '-ffp-contract=off', '-fno-strict-aliasing', '-fno-exceptions', '-fno-rtti',
    '-DTH_NATIVE_PLATFORM=1',
    '--use-port=sdl3', '--use-port=sdl3_ttf', '-sUSE_ZLIB=1',
  ];
  const tools = [import.meta.filename, resolve(import.meta.dirname, 'install-runtime.mjs'),
    resolve(import.meta.dirname, '../../common/contracts/sdl-runtime-identity.mjs'),
    resolve(import.meta.dirname, 'runtime-inputs.mjs'), ...objectCompilerInputs,
    resolve(root, 'scripts/build-sdl.mjs'), ...(release ? [acceptancePath] : [])];
  let hud;
  if (multiplayer) {
    const {webRoomHudBuild} = await import(pathToFileURL(resolve(common, 'tools/web-room-hud.mjs')));
    hud = webRoomHudBuild(common, built);
    sources.push(resolve(common, 'platform/web/netplay/BrowserPeerTransport.cpp'),
      ...['NetplayProtocol', 'NetplayCore', 'NetplaySession', 'SessionChannel'].map(file => resolve(common, 'core/netplay/' + file + '.cpp')),
      ...hud.sources, ...hud.imguiSources);
    headers.push(resolve(workspace, '../th075/web/cpp/sdl/ReplayPlayback.hpp'), ...headerInputs(hud.imgui, hud.overlay));
    tools.push(...hud.inputs, resolve(common, 'browser/adonis-calibration.mjs'));
    flags.push(...hud.flags, '-DIMGUI_DISABLE_WIN32_FUNCTIONS', '-I' + hud.imgui);
  }
  if (probes) {
    if (probes.replace) {
      const index = sources.indexOf(probes.replace);
      if (index < 0) throw Error('Missing translation unit: ' + probes.replace);
      sources.splice(index, 1);
      tools.push(probes.replace);
    }
    tools.push(...probes.inputs);
    sources.push(...probes.sources);
  }
  const extra = embeddedInputs([...sources, ...headers], workspace, readFileSync, resolve(common, 'include'));
  const inputs = [...new Set([...tools, ...headers, ...extra.files])];
  await printRuntimeInputs({workspace, root: workspace, sources, headers: inputs, flags});

  const sdk = resolve(process.env.TH075_EMSDK || process.env.EMSDK || resolve(workspace, '../../toolchains/emsdk'));
  const emcc = ['install', 'upstream'].map(part => resolve(sdk, part, 'emscripten/emcc.py')).find(existsSync);
  if (!emcc) throw Error('Set TH075_EMSDK or EMSDK');
  const receipt = resolve(built, probes ? 'test-harness-build.json' : 'build.json');
  rmSync(receipt, {force: true});
  mkdirSync(built, {recursive: true});
  hud?.generate();
  const compiler = createObjectCompiler({
    workspace, cwd: workspace, commonRoot: common, sources, headers, inputs,
    command: [process.env.TH_PYTHON || process.env.PYTHON || 'python', emcc],
    env: {...process.env, EM_CONFIG: process.env.EM_CONFIG || resolve(sdk, '.emscripten'), EMSDK: sdk,
      EMCC_CORES: process.env.EMCC_CORES || '4'},
    responseDirectory: built, objects: resolve(built, probes ? 'harness-objects' : 'objects'),
    generated: hud ? [hud.header] : [],
  });
  // Let one compile populate Emscripten's SDL port cache before starting workers.
  const units = sources.map(relativeName);
  const jobs = Math.max(1, Math.min(16, Number.parseInt(process.env.TH_BUILD_JOBS, 10) || 4));
  const first = await compiler.compile(units[0], flags);
  const rest = await compiler.compileAll(units.slice(1, units.length - (probes?.sources.length ?? 0)), flags, jobs);
  if (probes) rest.push(...await compiler.compileAll(probes.sources.map(relativeName), [...flags, ...probes.flags], jobs));
  const loader = resolve(built, probes ? 'th075-harness.mjs' : 'th075.mjs');
  const inventory = await compiler.link([
    ...flags, '--no-entry', '-sDEFAULT_TO_CXX=1', '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web,worker',
    '-sALLOW_MEMORY_GROWTH=1', '-sINITIAL_MEMORY=67108864', '-sMAXIMUM_MEMORY=536870912', '-sSTACK_SIZE=1048576',
    '-sINVOKE_RUN=0', '-sEXIT_RUNTIME=0', '-sFILESYSTEM=1', '-lidbfs.js', '-sASYNCIFY=1', '-sASYNCIFY_STACK_SIZE=2097152',
    '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2', '-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0',
    '-sEXPORTED_RUNTIME_METHODS=FS,IDBFS,HEAPU8,HEAP32,HEAPU32,UTF8ToString,ccall,stringToUTF8,lengthBytesUTF8',
    '-sEXPORTED_FUNCTIONS=' + hooks.join(','), first, ...rest, '--emit-symbol-map', '-o', loader,
  ]);
  const wasm = readFileSync(loader.replace(/\.mjs$/, '.wasm'));
  if (release) inspectSdlRuntime(wasm, 'th075', multiplayer ? 'multiplayer' : 'sdl3');
  const sourceNames = new Set(units);
  const files = Object.entries(inventory);
  writeFileSync(receipt, json({
    builtAt: new Date().toISOString(), eagler, multiplayer, published: false,
    kind: release ? 'th075-sdl3-web-release' : probes ? 'th075-sdl3-game-harness' : 'th075-sdl3-web-development', completeGame: release,
    acceptance: release ? 'reference/release-acceptance.json' : null,
    bytes: wasm.length, sha256: sha(wasm), loaderSha256: sha(readFileSync(loader)),
    architecture: {renderer: 'cpp-gles-semantic-batched', graphicsInterface: 'semantic-state-texture-matrix',
      vertexUpload: 'web-bufferData-direct-game-batches-cached-vao', legacyDevice: false},
    sources: Object.fromEntries(files.filter(([name]) => sourceNames.has(name))),
    headers: Object.fromEntries(files.filter(([name]) => !sourceNames.has(name))),
  }));
  console.log(JSON.stringify({loader, bytes: wasm.length}));
}


export async function packageTh075Runtime(workspace, mode) {
  const {multiplayer, common, built} = locations(workspace, mode);
  const runtime = resolve(workspace, 'web/sdl-runtime');
  const out = resolve(process.env.EAGLER_RUNTIME_OUTPUT ||
    resolve(workspace, multiplayer ? 'build-eagler-multiplayer' : 'build-eagler'));
  const build = readJson(resolve(built, 'build.json'));
  if (build.multiplayer !== multiplayer) throw Error('Runtime variant mismatch');
  if (!build.completeGame || !build.eagler || build.kind !== 'th075-sdl3-web-release' ||
      !Number.isFinite(Date.parse(build.builtAt))) throw Error('Build --release --eagler first');
  const wasm = readFileSync(resolve(built, 'th075.wasm'));
  const loader = readFileSync(resolve(built, 'th075.mjs'));
  if (sha(wasm) !== build.sha256) throw Error('Wasm hash mismatch');
  if (sha(loader) !== build.loaderSha256) throw Error('Loader hash mismatch');
  inspectSdlRuntime(wasm, 'th075', multiplayer ? 'multiplayer' : 'sdl3');
  for (const [path, expected] of Object.entries({...build.sources, ...build.headers})) {
    if (sha(readFileSync(resolve(workspace, path))) !== expected) throw Error('Stale Runtime source: ' + path);
  }

  const payload = new Map();
  const put = (name, bytes) => payload.set(name, Buffer.from(bytes));
  const version = (multiplayer ? '1.0.4-eagler-mp-' : '1.0.4-eagler-') + build.sha256.slice(0, 12);
  const {createCp932Map} = await import(pathToFileURL(resolve(common, 'tools/cp932.mjs')));
  put('runtime-crash-reporter.js', readFileSync(resolve(common, 'browser/runtime-crash-reporter.js')));
  put('th075.html', readFileSync(resolve(runtime, 'managed.html'), 'utf8')
    .replace('<head>', '<head><script src="runtime-crash-reporter.js"></script><meta name="eagler-data-provider" content="retail-memory">')
    .replace('src="managed.mjs"', 'src="shell.mjs"'));
  const marker = "/*TH075_EAGLER_BUILD*/{version:'development',completeGame:false}";
  const shell = readFileSync(resolve(runtime, 'shell.mjs'), 'utf8');
  if (!shell.includes(marker) || shell.includes('/*TH075_ROOM_HUD*/null') !== multiplayer) {
    throw Error('Wrong th075 shell variant');
  }
  put('shell.mjs', shell
    .replace('/*TH075_ROOM_HUD*/null', "(await import('./room-hud-bridge.mjs')).createRoomHudBridge")
    .replace(marker, JSON.stringify({version, completeGame: true, multiplayer, builtAt: build.builtAt, wasmSha256: build.sha256})));
  for (const name of ['managed.css', 'keyboard.mjs', 'directory-keyboard.mjs', 'display.mjs', 'save-sync.mjs']) {
    put(name, readFileSync(resolve(runtime, name)));
  }
  for (const name of ['local-replay.mjs', 'local-replay-native.mjs']) put(name, readFileSync(resolve(common, 'browser', name)));
  put('content-bundle.mjs', readFileSync(resolve(common, 'formats/th075-content.mjs')));
  if (multiplayer) {
    const {roomHudFiles, roomHudModule} = await import(pathToFileURL(resolve(common, 'tools/web-room-hud.mjs')));
    for (const [name, source] of roomHudFiles(common)) put(name, roomHudModule(source));
    put('multiplayer.mjs', readFileSync(resolve(runtime, 'multiplayer.mjs')));
    put('adonis-calibration.mjs', readFileSync(resolve(common, 'browser/adonis-calibration.mjs')));
  }
  put('fonts/cp932.bin', createCp932Map());
  put('th075.mjs', loader);
  put('th075.wasm', wasm);
  put('manifest.json', json({
    game: 'th075', protocol: 'eagler-touhou/1', adapter: 'sdl3-eagler', profile: multiplayer ? 'multiplayer' : 'production',
    variant: mode, product: multiplayer ? 'th075mp' : 'th075', multiplayer, version, builtAt: build.builtAt,
    features: {thprac: false, languages: true, focusHitbox: false, multiplayer}, music: ['ogg', 'none'],
    execution: {kind: build.kind, sha256: build.sha256, loaderSha256: build.loaderSha256},
  }));
  const identity = bytes => ({bytes: bytes.length, sha256: sha(bytes)});
  const code = ['th075.wasm', 'th075.mjs', 'shell.mjs', ...(multiplayer ? ['multiplayer.mjs'] : [])];
  put('crash-code-identities.json', json({files: code.map(path => ({path, ...identity(payload.get(path))}))}));
  const files = Object.fromEntries([...payload].map(([name, bytes]) => [name, identity(bytes)]));
  put('runtime-files.json', json({schema: 'eagler-touhou/runtime-directory/1', game: 'th075', files}));
  const previous = lstatSync(out, {throwIfNoEntry: false});
  if (previous) {
    if (!previous.isDirectory()) throw Error('Expected a Runtime output directory: ' + out);
    const entries = readdirSync(out, {recursive: true, withFileTypes: true});
    for (const entry of entries) {
      const path = relative(out, resolve(entry.parentPath, entry.name)).replaceAll('\\', '/');
      if (path === 'fonts' ? !entry.isDirectory() : !entry.isFile() || !payload.has(path)) {
        throw Error('Unexpected Runtime file: ' + path);
      }
    }
    if (entries.length) {
      const old = readJson(resolve(out, 'manifest.json'));
      const inventory = readJson(resolve(out, 'runtime-files.json'));
      if (old.game !== 'th075' || (old.multiplayer ?? false) !== multiplayer ||
          inventory.game !== 'th075' || inventory.schema !== 'eagler-touhou/runtime-directory/1') {
        throw Error('Wrong Runtime output variant: ' + out);
      }
    }
  }
  await installRuntime([{path: out, prepare(next) {
    for (const [name, bytes] of payload) {
      const path = resolve(next, name);
      mkdirSync(dirname(path), {recursive: true});
      writeFileSync(path, bytes);
    }
  }}]);
  console.log(JSON.stringify({out, version, files: Object.keys(files).length, wasm: build.sha256}));
}
