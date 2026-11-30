import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { runtimeFileNames } from '../lib/runtime-release.mjs';
import { assertRuntimeDataShell } from '../lib/runtime-data-provider.mjs';
import { assertRuntimeProtocolSources } from '../lib/runtime-protocol-shell.mjs';

const args = Object.create(null);
for (const argument of process.argv.slice(2)) {
  const match = /^--(template|core-build|single-core|fallback-core|output|max-file-bytes)=(.+)$/.exec(argument);
  if (!match || args[match[1]]) throw Error('Use --template=DIR --core-build=PTHREAD_DIR --single-core=DIR --output=NEW_DIRECTORY [--max-file-bytes=N]');
  args[match[1]] = match[1] === 'max-file-bytes' ? match[2] : resolve(match[2]);
}
const template = args.template, core = args['core-build'], output = args.output;
const single = args['single-core'] ?? args['fallback-core'];
if (args['single-core'] && args['fallback-core']) throw Error('Supply only --single-core');
if (!template || !core || !single || !output || new Set([template, core, single, output]).size !== 4)
  throw Error('Supply distinct --template, pthread --core-build, --single-core and --output directories');
const maxBytes = args['max-file-bytes'] == null ? Infinity : Number(args['max-file-bytes']);
if (args['max-file-bytes'] != null && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) throw Error('Invalid file size limit');

const identity = bytes => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
async function checked(directory, name, expected) {
  const bytes = await readFile(resolve(directory, name));
  const actual = identity(bytes);
  if (actual.bytes !== expected?.bytes || actual.sha256 !== expected?.sha256)
    throw Error('Stale TH14 runtime file: ' + name);
  return bytes;
}
const templateManifest = JSON.parse(await readFile(resolve(template, 'runtime-files.json'), 'utf8'));
if (templateManifest.schema !== 'eagler-touhou/runtime-directory/1' || templateManifest.game !== 'th14')
  throw Error('Missing TH14 runtime template manifest');
const names = runtimeFileNames('th14', templateManifest.files);
const build = JSON.parse(await readFile(resolve(core, 'build.json'), 'utf8'));
if (!build.flags?.includes('-DPORT_TITLE=14') || !build.flags.includes('--use-port=sdl3_ttf') || !build.runtimeFiles ||
    build.sha256 !== build.runtimeFiles['th14-sdl.wasm']?.sha256 ||
    build.loaderSha256 !== build.runtimeFiles['th14-sdl.mjs']?.sha256)
  throw Error('Expected a TH14 GLES core build with verified runtime files');

const replacements = new Map();
for (const [name, expected] of Object.entries(build.runtimeFiles)) {
  if (!names.includes(name) || !/^(?:th14-sdl\.(?:mjs|wasm)|Th14[A-Za-z0-9]+\.mjs|eagler-host\.mjs|shell\.mjs)$/.test(name))
    throw Error('Unexpected TH14 core output: ' + name);
  replacements.set(name, await checked(core, name, expected));
}
if (!replacements.has('th14-sdl.mjs') || !replacements.has('th14-sdl.wasm'))
  throw Error('TH14 core loader and Wasm must be replaced together');

const readTemplate = name => checked(template, name, templateManifest.files[name]);
const manifest = JSON.parse(await readTemplate('manifest.json'));
if (manifest.game !== 'th14' || manifest.protocol !== 'eagler-touhou/1' || manifest.execution?.backend !== 'gles')
  throw Error('Expected a TH14 GLES template');
const multiplayer=build.flags.includes('-DTH14_MULTIPLAYER=1');
const variant=multiplayer?'multiplayer':'normal';
const version = '1.00b-thp-' + build.sha256.slice(0, 12);
manifest.version = version;
const thprac = !multiplayer&&build.flags.includes('-DTH14_ENABLE_THPRAC=1');
if (thprac && (!replacements.has('shell.mjs') || !build.commonBindings?.['third_party/imgui/imgui.cpp']))
  throw Error('Missing TH14 ImGui build identity or host shell');
const languages = build.flags.includes('-DTH_ENABLE_THCRAP=1');
manifest.features = {...manifest.features, thprac, languages};
if(multiplayer){
  manifest.product='th14mp';manifest.variant=variant;manifest.profile=variant;
  manifest.features.multiplayer=true;
}
manifest.execution.sha256 = build.sha256;
manifest.execution.loaderSha256 = build.loaderSha256;
const singleBuild = JSON.parse(await readFile(resolve(single, 'build.json'), 'utf8'));
if (!build.flags.includes('-pthread') ||
    !singleBuild.flags?.includes('-DPORT_TITLE=14') || !singleBuild.flags.includes('--use-port=sdl3_ttf') ||
    singleBuild.flags.includes('-pthread') || !singleBuild.runtimeFiles ||
    singleBuild.flags.includes('-DTH14_MULTIPLAYER=1') !== multiplayer ||
    ['-DTH14_ENABLE_THPRAC=1', '-DTH_ENABLE_THCRAP=1'].some(flag => singleBuild.flags.includes(flag) !== build.flags.includes(flag)))
  throw Error('Expected compatible pthread and single-threaded TH14 builds');

const singleNames = ['th14-sdl-single.wasm', 'th14-sdl-single.mjs'];
for (const name of singleNames) {
  const original = name.replace('-single', '');
  replacements.set(name, await checked(single, original, singleBuild.runtimeFiles[original]));
}
const singleThreaded = {
  sha256: identity(replacements.get('th14-sdl-single.wasm')).sha256,
  loaderSha256: identity(replacements.get('th14-sdl-single.mjs')).sha256,
};
manifest.execution.singleThreaded = singleThreaded;
replacements.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));

const originalShell = (await checked(single, 'shell.mjs', singleBuild.runtimeFiles['shell.mjs'])).toString('utf8');
if (!originalShell.includes("const entry='./th14-sdl-single.';"))
  throw Error('Rebuild the TH14 shell with the single-threaded browser entry');
const buildInfo = /\/\*TH14_BUILD_INFO\*\/\{[^\n]+?\}(?=;)/g;
if ([...originalShell.matchAll(buildInfo)].length !== 1) throw Error('Missing TH14 shell build identity');
const shell = originalShell.replace(buildInfo, '/*TH14_BUILD_INFO*/' + JSON.stringify({
  version, completeGame: manifest.completeGame === true, nativeEquivalent: manifest.nativeEquivalent === true, sha256: build.sha256,
  singleThreaded,
}));
const originalHtml = (await readTemplate('th14.html')).toString('utf8');
const canvas = /<canvas\b[^>]*\bid="canvas"[^>]*>/g;
if ([...originalHtml.matchAll(canvas)].length !== 1) throw Error('Missing TH14 canvas');
const reporterName = 'runtime-crash-reporter.js';
const crashCodeName = 'crash-code-identities.json';
const reporterTag = '<script src="' + reporterName + '"></script>';
const shellTag = '<script type="module" src="shell.mjs"></script>';
if (!originalHtml.includes(shellTag)) throw Error('Missing TH14 module entry');
const html = originalHtml.replace(reporterTag, '').replace(shellTag, reporterTag + shellTag).replace(canvas, tag =>
  tag.replace(/\s(?:width|height)="\d+"/g, '').replace(/>$/, ' width="1280" height="960">'));
assertRuntimeDataShell(html, 'th14', variant);
const host = replacements.get('eagler-host.mjs') ?? await readTemplate('eagler-host.mjs');
assertRuntimeProtocolSources([shell, host.toString('utf8'),
  (await readTemplate('runtime-epoch.mjs')).toString('utf8')], 'th14', variant);
replacements.set('shell.mjs', Buffer.from(shell));
replacements.set('th14.html', Buffer.from(html));
replacements.set(reporterName, await readFile(new URL('../../common/browser/' + reporterName, import.meta.url)));
replacements.set(crashCodeName, Buffer.from(JSON.stringify({
  files: ['th14-sdl.wasm', 'th14-sdl.mjs', 'shell.mjs', ...singleNames].map(path => ({path, ...identity(replacements.get(path))})),
}, null, 2) + '\n'));

const resources = JSON.parse(await readTemplate('resources.json'));
const obsoleteFonts = /^fonts\/(?:font[0-7]\.bin(?:\.gz)?|blend4444\.bin(?:\.gz)?|msgothic\.ttc|unifont\.otf)$/;
const obsoleteMounts = new Set(['/msgothic.ttc', '/unifont.otf']);
resources.resources = resources.resources.filter(({path, url}) =>
  !obsoleteMounts.has(path) && !obsoleteFonts.test(path?.slice(1)) && !obsoleteFonts.test(url?.slice(2)));
replacements.set('resources.json', Buffer.from(JSON.stringify(resources, null, 2) + '\n'));

for (const name of names) await readTemplate(name);
const obsoletePracticeFiles = new Set(['Th14PracticeUi.mjs', 'Th14PracticeCatalog.mjs']);
const outputNames = names.filter(name => !obsoletePracticeFiles.has(name) && !obsoleteFonts.test(name));
for (const name of [reporterName, crashCodeName, ...singleNames])
  if (!outputNames.includes(name)) outputNames.push(name);
for (const name of outputNames) {
  const size = replacements.get(name)?.length ?? templateManifest.files[name]?.bytes;
  if (!(size <= maxBytes)) throw Error('TH14 runtime exceeds file size limit: ' + name);
}
await mkdir(output);
const files = {};
for (const name of outputNames) {
  const bytes = replacements.get(name) ?? await readTemplate(name);
  const target = resolve(output, name);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: 'wx' });
  files[name] = identity(bytes);
}
runtimeFileNames('th14', files);
await writeFile(resolve(output, 'runtime-files.json'), JSON.stringify({
  schema: templateManifest.schema, game: 'th14', files,
}, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ game: 'th14', version, files: outputNames.length, wasm: files['th14-sdl.wasm'] }));
