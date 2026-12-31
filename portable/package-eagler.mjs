import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=resolve(import.meta.dirname,'..');
const common = process.env.EAGLER_COMMON_ROOT ?? resolve(root, '../../common');
const {writeSdlPackage} = await import(pathToFileURL(resolve(common, 'tools/write-sdl-package.mjs')).href);
const {renderLocalReplayShell}=await import(pathToFileURL(resolve(common,'tools/sync-local-replay.mjs')).href);
const {readSdlBuild}=await import(pathToFileURL(resolve(common,'tools/read-sdl-build.mjs')).href);
const game='th10';
if(process.argv.includes('--multiplayer')||process.argv.includes('--multiplayer-fixtures'))throw Error('Use the multiplayer build and package entry');
const presentationLab=process.argv.includes('--presentation-lab');
const out=process.env.EAGLER_RUNTIME_OUTPUT?resolve(process.env.EAGLER_RUNTIME_OUTPUT):presentationLab?resolve(root,'artifacts/presentation-lab/runtime'):resolve(root,'build-eagler');
const profile=presentationLab?'presentation-lab':'sdl3';
const buildRoot=resolve(root,'web',process.env.TH10_OUTPUT??('artifacts/'+profile));
const fonts=process.env.EAGLER_FONT_ROOT;
if(!fonts)throw Error('Set EAGLER_FONT_ROOT to the private SDL-native font resource directory');
const labExports = presentationLab
  ? createRequire(import.meta.url)('../../../tests/th10/presentation-lab/native-abi.mjs').TH10_PRESENTATION_LAB_EXPORTS
  : [];
const {build,program,wasm,loader}=readSdlBuild(root,buildRoot,game,profile,labExports);
const thprac = build.features?.thprac === true;
const runtimeNames = ['startup-branding.mjs', 'shell.mjs', 'eagler-host.mjs', 'directory-keyboard.mjs',
  ...(thprac ? ['practice.mjs', 'practice-config.mjs', 'practice-sections.mjs'] : [])];
const shellRoot = resolve(root, 'web/sdl-runtime');
const entry = game + '.html';
const contents = {
  [entry]: readFileSync(resolve(shellRoot, entry), 'utf8').replace('<head>', '<head><meta name="eagler-data-provider" content="retail-memory">'),
  'runtime-inbox.mjs': readFileSync(resolve(common, 'browser/runtime-inbox.mjs')),
  'webgl-presentation.mjs': readFileSync(resolve(common, 'browser/webgl-presentation.mjs')),
  'save-sync.mjs': readFileSync(resolve(common, 'browser/save-sync.mjs')),
  'motion-replay.mjs': readFileSync(resolve(root, 'portable/browser/motion-replay.mjs')),
  [program.loader]: loader,
  [program.wasm]: wasm,
};
for (const name of runtimeNames) {
  const source = resolve(shellRoot, name);
  contents[name] = name === 'shell.mjs' ? renderLocalReplayShell(readFileSync(source, 'utf8'), source) : readFileSync(source);
}
const resources = ['blend.bin', 'codepages.bin'].map(name => {
  const bytes = readFileSync(resolve(fonts, name));
  contents['fonts/' + name] = bytes;
  return {path: '/fonts/' + name, url: './fonts/' + name, bytes: bytes.length};
});
contents['resources.json'] = JSON.stringify({schema:'eagler-sdl-resources/1', game, resources}, null, 2) + '\n';
const features = {thprac, languages: build.features?.languages === true, focusHitbox: build.features?.focusHitbox === true};
contents['manifest.json'] = JSON.stringify({
  game, protocol:'eagler-touhou/1', adapter:'sdl3-eagler', profile: presentationLab ? 'presentation-lab' : 'production',
  builtAt: build.builtAt, version: build.version, features, music:['ogg-stream','ogg-full','none'], touchReplay:false,
  execution:{kind:build.kind, sha256:build.sha256, loaderSha256:build.loaderSha256, architecture:build.architecture},
}, null, 2) + '\n';
const files = writeSdlPackage(out, game, contents);
console.log(JSON.stringify({game, out, files, wasm:build.sha256}, null, 2));
