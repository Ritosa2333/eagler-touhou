import {
  readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync,
} from 'node:fs';
import {resolve, dirname, relative, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {TH10_PRESENTATION_LAB_EXPORTS} from './presentation-lab/native-abi.mjs';
const {roomHudFiles,roomHudModule}=await import(pathToFileURL(resolve(process.env.EAGLER_COMMON_ROOT??resolve(import.meta.dirname,'../../../common'),'tools/web-room-hud.mjs')).href);
const {renderLocalReplayShell}=await import(pathToFileURL(resolve(process.env.EAGLER_COMMON_ROOT??resolve(import.meta.dirname,'../../../common'),'tools/sync-local-replay.mjs')).href);

const {readSdlBuild,sha256}=await import(pathToFileURL(resolve(process.env.EAGLER_COMMON_ROOT??resolve(import.meta.dirname,'../../../common'),'tools/read-sdl-build.mjs')).href);
export {sha256};

export function resolvePackagePlan(root, args = []) {
  if (args.includes('--multiplayer-fixtures')) {
    throw Error('Multiplayer fixture binaries are diagnostic-only and cannot be packaged.');
  }
  const game = 'th10';
  const presentationLab = args.includes('--presentation-lab');
  const multiplayer = args.includes('--multiplayer');
  if (presentationLab && multiplayer) {
    throw Error('Presentation Lab and multiplayer are separate build variants.');
  }
  if (multiplayer && game !== 'th10') {
    throw Error('The multiplayer Runtime package is only defined for TH10.');
  }

  const buildProfile = presentationLab ? 'presentation-lab' : multiplayer ? 'multiplayer' : 'sdl3';
  const variant = multiplayer ? 'multiplayer' : 'normal';
  const out = process.env.EAGLER_RUNTIME_OUTPUT ? resolve(process.env.EAGLER_RUNTIME_OUTPUT) : presentationLab
    ? resolve(root, 'artifacts/presentation-lab/runtime')
    : multiplayer ? resolve(root, 'build-eagler-multiplayer') : resolve(root, 'build-eagler');
  const buildRoot = resolve(root, 'web', process.env.TH10_OUTPUT ?? ('artifacts/' + buildProfile));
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
    music: ['ogg-stream', 'ogg-full', 'none', ...(game === 'th08' ? ['midi'] : [])],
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
} = {}) {
  const plan = resolvePackagePlan(root, args);
  const {game, presentationLab, multiplayer, buildProfile, variant, out, buildRoot} = plan;
  const commonRoot=resolve(process.env.EAGLER_COMMON_ROOT??resolve(root,'../../common'));
  if (!fonts) throw Error('Set EAGLER_FONT_ROOT to the private SDL-native font resource directory');

  const {build, wasm, loader} = readSdlBuild(root, buildRoot, game, buildProfile, TH10_PRESENTATION_LAB_EXPORTS);

  const entry = game === 'th08' ? 'th08-modern.html' : 'th10.html';
  const fontNames = game === 'th08' ? ['msgothic.ttc', 'blend.bin', 'cp932.bin'] : ['blend.bin', 'codepages.bin'];
  const thprac = build.features?.thprac === true;
  const runtimeNames = [
    'startup-branding.mjs', 'shell.mjs', 'eagler-host.mjs', 'directory-keyboard.mjs', 'save-storage.mjs',
    ...(game === 'th10' ? ['practice-loader.mjs'] : []),
    ...(thprac || multiplayer ? ['practice.mjs', 'practice-config.mjs', 'practice-sections.mjs'] : []),
  ];
  const hud = multiplayer ? roomHudFiles(commonRoot) : new Map();
  const names = [
    entry, 'manifest.json', ...runtimeNames, 'save-sync.mjs', 'motion-replay.mjs', ...(multiplayer?['adonis-calibration.mjs',...hud.keys()]:[]), ...(game==='th10'?['replay-file-policy.mjs']:[]),
    game + '-sdl.mjs', game + '-sdl.wasm', 'resources.json',
    ...fontNames.map(name => 'fonts/' + name),
  ];
  const allowed = new Set([...names, 'runtime-files.json']);
  function walk(dir) {
    return existsSync(dir)
      ? readdirSync(dir, {withFileTypes: true}).flatMap(entry =>
          entry.isDirectory() ? walk(resolve(dir, entry.name)) : [resolve(dir, entry.name)])
      : [];
  }
  const write = (name, bytes) => {
    const path = resolve(out, name);
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, bytes);
  };

  const shellRoot = resolve(root, 'web/sdl-runtime');
  const html = readFileSync(resolve(shellRoot, game + '.html'), 'utf8')
    .replace('<head>', '<head><meta name="eagler-data-provider" content="retail-memory">');
  const shellFiles = Object.fromEntries(runtimeNames.map(name => [name, readFileSync(resolve(shellRoot, name))]));
  let shellSource=renderLocalReplayShell(shellFiles['shell.mjs'].toString('utf8'),resolve(shellRoot,'shell.mjs'));
  shellFiles['save-sync.mjs']=readFileSync(resolve(commonRoot,'browser/save-sync.mjs'));
  if(multiplayer){
    shellSource=shellSource.replace('/*TH10_ROOM_HUD*/null',"(await import('./room-hud-bridge.mjs')).createRoomHudBridge");
    shellFiles['adonis-calibration.mjs']=readFileSync(resolve(commonRoot,'browser/adonis-calibration.mjs'));
    for (const [name,source] of hud) shellFiles[name]=Buffer.from(roomHudModule(source));
  }
  shellFiles['shell.mjs']=Buffer.from(shellSource);
  const replayHelper = readFileSync(resolve(root, 'portable/browser/motion-replay.mjs'));
  const replayPolicy = game==='th10'?{'replay-file-policy.mjs':readFileSync(resolve(root,'portable/browser/replay-file-policy.mjs'))}:{};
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
    ...replayPolicy,
    [game + '-sdl.mjs']: loader,
    [game + '-sdl.wasm']: wasm,
    'manifest.json': manifestBytes,
    'resources.json': resourcesBytes,
    ...Object.fromEntries(resources.map(({name, bytes}) => ['fonts/' + name, bytes])),
  };

  if (game === 'th10') {
    rmSync(resolve(out, 'fonts/msgothic.ttc'), {force: true});
    rmSync(resolve(out, 'fonts/simhei.ttf'), {force: true});
  }
  for (const path of walk(out)) {
    if (!allowed.has(relative(out, path).split(sep).join('/'))) {
      throw Error('Unexpected file in output; select a clean output directory: ' + path);
    }
  }
  for (const [name, bytes] of Object.entries(packagedBytes)) write(name, bytes);
  const files = Object.fromEntries(names.map(name => {
    const bytes = readFileSync(resolve(out, name));
    return [name, {bytes: bytes.length, sha256: sha256(bytes)}];
  }));
  write('runtime-files.json', Buffer.from(JSON.stringify({
    schema: 'eagler-touhou/runtime-directory/1', game, files,
  }, null, 2) + '\n'));

  const result = {game, out, variant, files: names.length, wasm: build.sha256};
  console.log(JSON.stringify(result, null, 2));
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  packageEagler();
}
