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
if (port === 'th08-mp') {
  const packaged = JSON.parse(await readFile(join(prepared.entry, '../..', 'native-runtime.json'), 'utf8'));
  const files = packaged.variants.find(row => row.target === build.target).files;
  for (const path of ['bin/fonts/msgothic.ttc', 'bin/fonts/blend.bin', 'bin/fonts/codepages.bin', 'bin/unifont.otf'])
    assert.ok(files.some(file => file.path === path && file.bytes > 0), 'Missing ' + path);
}
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SDL_')));
const unavailableDriver = 'native-entry-not-a-driver';
Object.assign(env, {SDL_VIDEO_DRIVER:unavailableDriver, SDL_VIDEODRIVER:unavailableDriver,
  SDL_AUDIO_DRIVER:'dummy', SDL_AUDIODRIVER:'dummy'});
// Current hosts take the launcher arguments. Older standalone runners use directory flags.
const legacyDirectories = ['th13-mp', 'th14-mp', 'th17-mp'].includes(port);
const [contentFlag, saveFlag] = legacyDirectories ? ['--data-dir', '--save-dir'] : ['--content', '--save'];
function invoke(entry, args, input, status = 1) {
  const result = spawnSync(emulator || entry, emulator ? [...emulatorArgs, entry, ...args] : args,
    {input, env, encoding:'utf8', windowsHide:true, timeout:60000});
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result;
}
const run = (entry, launch) => {
  const args = [contentFlag, join(output, 'missing-content'), saveFlag, join(output, 'save')];
  if (launch) args.push('--launcher-room');
  const result = invoke(entry, args, launch && JSON.stringify(launch) + '\n');
  return result.stdout + result.stderr;
};
const valid = run(prepared.entry);
await writeFile(join(output, 'valid-package.log'), valid);
assert.doesNotMatch(valid, /Native Runtime:/);
if (['th08-mp', 'th10-mp'].includes(port)) {
  const reachedVideo = /SDL|video|Cannot (?:open|initialize)/i;
  assert.match(valid, reachedVideo);
  const generation = invoke(prepared.entry, ['--room-generation'], undefined, 0).stdout.trim();
  assert.equal(generation, prepared.runtimeGeneration);
  const launch = {
    code:'1234', run:2, seat:1, client:'test_player_02',
    gameplay:'ws://127.0.0.1:1/?room=' + product + '-1234&run=2&player=1',
    room:{runtimeGeneration:generation, seats:[{loadout:0},{loadout:1}], difficulty:1},
  };
  // With a valid handoff the game reaches the intentionally unavailable video
  // driver. A stale generation or invalid seat must fail before device setup.
  assert.match(run(prepared.entry, launch), reachedVideo);
  assert.match(run(prepared.entry, {...launch, seat:2}), /Invalid cooperative room parameter/);
  assert.match(run(prepared.entry, {...launch, room:{...launch.room, runtimeGeneration:'stale'}}),
    /requires the prepared Runtime generation/);
  assert.match(run(prepared.entry, {...launch, spectator:true, seat:null,
    gameplay:'ws://127.0.0.1:1/?room=' + product + '-1234&run=2&spectator=' + launch.client,
    room:{...launch.room, seats:[...launch.room.seats,{loadout:2}], challengeMode:true,
      challengeKeepBullets:true, adonisMode:1, inputDelayAuto:true}}), reachedVideo);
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
