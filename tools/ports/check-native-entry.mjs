import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {nativeRuntimeGeneration, packageNativeRuntimes} from '../../launcher/lib/native-runtime-release.mjs';

const [port, installation, manifest, destination, emulator, ...emulatorArgs] = process.argv.slice(2);
assert(/^th[0-9]+-mp$/.test(port) && installation && manifest && destination && (!emulatorArgs.length || emulator),
  'Usage: check-native-entry.mjs PORT INSTALL MANIFEST OUTPUT [EMULATOR [ARGS...]]');
const root = resolve(installation), output = resolve(destination), product = port.replace('-', '');
const build = JSON.parse(await readFile(join(root, 'native-build.json'), 'utf8'));
assert.equal(build.product, product);
assert.match(build.target, /^(?:linux|windows)-(?:x86|x64|arm64|arm)$/);
const windows = build.target.startsWith('windows-');
assert.equal(build.entry, 'bin/' + port + (windows ? '.exe' : ''));
const [prepared] = await packageNativeRuntimes({product, sources:{native:build},
  packages:[{root, target:build.target, entry:build.entry, installManifest:resolve(manifest)}]}, output);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SDL_')));
const unavailableDriver = 'native-entry-not-a-driver';
Object.assign(env, {SDL_VIDEO_DRIVER:unavailableDriver, SDL_VIDEODRIVER:unavailableDriver,
  SDL_AUDIO_DRIVER:'dummy', SDL_AUDIODRIVER:'dummy'});
// Current hosts take the launcher arguments. Older standalone runners use directory flags.
const legacyDirectories = ['th13-mp', 'th14-mp', 'th17-mp'].includes(port);
const [contentFlag, saveFlag] = legacyDirectories ? ['--data-dir', '--save-dir'] : ['--content', '--save'];
const run = entry => {
  const args = [contentFlag, join(output, 'missing-content'), saveFlag, join(output, 'save')];
  const result = spawnSync(emulator || entry, emulator ? [...emulatorArgs, entry, ...args] : args, {env, encoding:'utf8', windowsHide:true, timeout:60000});
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  return result.stdout + result.stderr;
};
const valid = run(prepared.entry);
await writeFile(join(output, 'valid-package.log'), valid);
assert.doesNotMatch(valid, /Native Runtime:/);
if (['th08-mp', 'th10-mp'].includes(port)) {
  assert.match(valid, /SDL|video|Cannot (?:open|initialize)/i);
} else {
  assert.equal(valid.trim().replace(/^SDL_Init: /, ''), unavailableDriver + ' not available');
}

const wrong = join(output, 'wrong-entry');
await cp(prepared.root, wrong, {recursive:true});
const declaration = join(wrong, 'native-runtime.json');
const metadata = JSON.parse(await readFile(declaration, 'utf8'));
const variant = metadata.variants.find(item => item.target === build.target);
const originalEntry = variant.files.find(file => file.path === variant.entry);
variant.entry = windows ? 'bin/different-program.exe' : 'bin/different-program';
await cp(join(wrong, build.entry), join(wrong, variant.entry));
variant.files.push({...originalEntry, path:variant.entry});
metadata.generation = nativeRuntimeGeneration(metadata);
await writeFile(declaration, JSON.stringify(metadata));
const rejected = run(join(wrong, build.entry));
await writeFile(join(output, 'different-entry.log'), rejected);
assert.match(rejected, /entry does not identify the running program/);
await writeFile(join(output, 'result.json'), JSON.stringify({port, target:build.target,
  validPackageReachedSdl:true, differentFileEntryRejected:true}, null, 2) + '\n');
console.log(`${port} | ${build.target} | prepared entry and different-file rejection passed`);
