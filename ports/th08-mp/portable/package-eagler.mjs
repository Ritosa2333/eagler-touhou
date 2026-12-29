import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const common = process.env.EAGLER_COMMON_ROOT ?? resolve(import.meta.dirname, '../../../common');
const {writeSdlPackage} = await import(pathToFileURL(resolve(common, 'tools/write-sdl-package.mjs')).href);
const {roomHudFiles,roomHudModule} = await import(pathToFileURL(resolve(common, 'tools/web-room-hud.mjs')).href);
const {readSdlBuild,sha256} = await import(pathToFileURL(resolve(common,'tools/read-sdl-build.mjs')).href);
export {sha256};

export function resolvePackagePlan(root, args = []) {
  if (args.includes('--multiplayer-fixtures')) throw Error('Multiplayer fixtures cannot be packaged');
  const game = 'th08';
  const presentationLab = args.includes('--presentation-lab');
  const multiplayer = args.includes('--multiplayer');
  if (presentationLab && multiplayer) {
    throw Error('Presentation Lab and multiplayer are separate build variants.');
  }

  const buildProfile = presentationLab ? 'presentation-lab' : multiplayer ? 'multiplayer' : 'sdl3';
  const variant = multiplayer ? 'multiplayer' : 'normal';
  const out = process.env.EAGLER_RUNTIME_OUTPUT ? resolve(process.env.EAGLER_RUNTIME_OUTPUT) : presentationLab
    ? resolve(root, 'artifacts/presentation-lab/runtime')
    : multiplayer ? resolve(root, 'build-eagler-multiplayer') : resolve(root, 'build-eagler');
  const buildRoot = process.env.TH08_OUTPUT ? resolve(root, 'web', process.env.TH08_OUTPUT)
    : resolve(process.env.TH08_MP_BUILD_ROOT || resolve(root, 'web/artifacts', buildProfile));
  return {game, presentationLab, multiplayer, buildProfile, variant, out, buildRoot};
}

export function createRuntimeManifest({game, build, presentationLab, multiplayer}) {
  const features = {
    thprac: build.features?.thprac === true,
    languages: build.features?.languages === true,
    focusHitbox: build.features?.focusHitbox === true,
    ...(multiplayer ? {multiplayer: true} : {}),
  };
  return {
    game,
    builtAt: build.builtAt,
    protocol: 'eagler-touhou/1',
    adapter: 'sdl3-eagler',
    profile: presentationLab ? 'presentation-lab' : multiplayer ? 'multiplayer' : 'production',
    ...(multiplayer ? {product: game + 'mp', variant: 'multiplayer'} : {}),
    version: build.version,
    features,
    music: ['ogg-stream', 'ogg-full', 'none', 'midi'],
    touchReplay: false,
    execution: {
      kind: build.kind,
      sha256: build.sha256,
      loaderSha256: build.loaderSha256,
      architecture: build.architecture,
    },
  };
}

export function packageEagler({
  root = resolve(import.meta.dirname, '..'),
  args = process.argv.slice(2),
  fonts = process.env.EAGLER_FONT_ROOT,
  commonRoot = process.env.EAGLER_COMMON_ROOT ?? resolve(root, '../../common'),
} = {}) {
  const plan = resolvePackagePlan(root, args);
  const {game, presentationLab, multiplayer, buildProfile, variant, out, buildRoot} = plan;
  if (!fonts) throw Error('Set EAGLER_FONT_ROOT to the private SDL-native font resource directory');

  const labExports = presentationLab
    ? createRequire(import.meta.url)('../../../tests/th08/presentation-lab/native-abi.mjs').TH08_PRESENTATION_LAB_EXPORTS
    : [];
  const {build, program, wasm, loader} = readSdlBuild(root, buildRoot, game, buildProfile, labExports);

  const entry = game + '.html';
  const fontNames = ['blend.bin', 'cp932.bin'];
  const runtimeNames = [
    'startup-branding.mjs', 'shell.mjs', 'eagler-host.mjs', 'directory-keyboard.mjs', 'save-storage.mjs',
    'practice.mjs', 'practice-config.mjs', 'practice-sections.mjs', 'multiplayer-host.mjs',
  ];
  const hudFiles = multiplayer ? roomHudFiles(commonRoot) : new Map();
  const shellRoot = resolve(root, 'web/sdl-runtime');
  const html = readFileSync(resolve(shellRoot, game + '.html'), 'utf8')
    .replace('<head>', '<head><meta name="eagler-data-provider" content="retail-memory">');
  const shellFiles = Object.fromEntries(runtimeNames.map(name => [name, readFileSync(resolve(shellRoot, name))]));
  shellFiles['runtime-inbox.mjs'] = readFileSync(resolve(commonRoot, 'browser/runtime-inbox.mjs'));
  shellFiles['adonis-calibration.mjs']=readFileSync(resolve(commonRoot,'browser/adonis-calibration.mjs'));
  shellFiles['shell.mjs']=Buffer.from(shellFiles['shell.mjs'].toString('utf8')
    .replace('/*TH08_ROOM_HUD*/null',multiplayer ? "(await import('./room-hud-bridge.mjs')).createRoomHudBridge" : 'null'));
  for(const [name,source] of hudFiles)shellFiles[name]=Buffer.from(roomHudModule(source));
  const replayHelper = readFileSync(resolve(root, 'portable/browser/motion-replay.mjs'));
  const resources = fontNames.map(name => {
    const bytes = readFileSync(resolve(fonts, name));
    return {name, bytes, entry: {path: '/fonts/' + name, url: './fonts/' + name, bytes: bytes.length}};
  });
  const manifest = createRuntimeManifest({game, build, presentationLab, multiplayer});
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const resourcesBytes = Buffer.from(JSON.stringify({
    schema: 'eagler-sdl-resources/1', game, resources: resources.map(item => item.entry),
  }, null, 2) + '\n');
  const packagedBytes = {
    [entry]: Buffer.from(html),
    ...shellFiles,
    'motion-replay.mjs': replayHelper,
    [program.loader]: loader,
    [program.wasm]: wasm,
    'manifest.json': manifestBytes,
    'resources.json': resourcesBytes,
    ...Object.fromEntries(resources.map(({name, bytes}) => ['fonts/' + name, bytes])),
  };

  const files = writeSdlPackage(out, game, packagedBytes);
  const result = {game, out, variant, files, wasm: build.sha256};
  console.log(JSON.stringify(result, null, 2));
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  packageEagler();
}
