import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {cp, readFile, writeFile} from 'node:fs/promises';
import {join, relative, resolve} from 'node:path';
import {gameIdForProduct, PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {nativeLaunchProfiles} from '../../common/contracts/native-launch.mjs';
import {TH19_VERSUS_RULES} from '../../common/contracts/th19-versus-rules.mjs';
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
const game = gameIdForProduct(product);
const {nativeLaunch, desktopLaunch} = nativeLaunchProfiles(game, true);
const runtime = desktopLaunch?.multiplayer ?? nativeLaunch?.multiplayer;
if (runtime) {
  assert.equal(runtime.product, product);
  assert.equal(runtime.target, port);
}
const rules = runtime && PRODUCT_GAMES[game].multiplayer;
const cooperative = rules?.gameplay === 'cooperative';
const versus = rules?.gameplay === 'versus';
const th19 = versus && game === 'th19';
const pc98 = ['th01','th02','th03','th04'].includes(game);
const legacyDirectories = !runtime && ['th13-mp', 'th14-mp', 'th17-mp'].includes(port);
const callback = ['th06-mp', 'th07-mp'].includes(port);
const [contentFlag, saveFlag] = legacyDirectories ? ['--data-dir', '--save-dir'] : ['--content', '--save'];
function invoke(entry, args, input, status = 1) {
  const result = spawnSync(emulator || entry, emulator ? [...emulatorArgs, entry, ...args] : args,
    {input, env, encoding:'utf8', windowsHide:true, timeout:60000});
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result;
}
const run = (entry, launch, rejected = false) => {
  const save = join(output, rejected ? 'rejected-save' : 'save');
  const args = [contentFlag, join(output, 'missing-content'), saveFlag, save];
  if (callback) args.push('--archive', join(output, 'missing-archive'));
  if (launch) args.push('--launcher-room');
  const result = invoke(entry, args, launch && JSON.stringify(launch) + '\n');
  if (rejected) assert.equal(existsSync(save), false, 'Rejected room touched game saves');
  return result.stdout + result.stderr;
};
const valid = run(prepared.entry);
await writeFile(join(output, 'valid-package.log'), valid);
assert.doesNotMatch(valid, /Native Runtime:/);
const videoFailure = /native-entry-not-a-driver|SDL_Init|Cannot (?:open|initialize) (?:SDL|video)/i;
if (cooperative || versus) {
  // Callback hosts validate the room and archive before initializing SDL.
  const reachedDevice = new RegExp(videoFailure.source + '|Cannot open ' + port + ': .*missing-content' +
    '|Cannot open ' + game + ' content or video:', 'i');
  const accepted = th19 ? /Invalid TH19 archive: .*missing-content/i :
    callback ? new RegExp('Cannot prepare ' + game + ' launch:') : reachedDevice;
  assert.match(valid, th19 ? /TH19 expects a valid launcher room/ : callback ? /Missing launcher room/ : reachedDevice);
  const generation = invoke(prepared.entry, ['--room-generation'], undefined, 0).stdout.trim();
  assert.equal(generation, prepared.runtimeGeneration);
  const launch = {
    code:'1234', run:2, seat:1, client:'test_player_02',
    gameplay:'ws://127.0.0.1:1/?room=' + product + '-1234&run=2&player=1',
    room:{runtimeGeneration:generation, seats:[{loadout:0},{loadout:Math.min(1, rules.loadouts.length - 1)}], difficulty:1},
  };
  if (th19) {
    launch.signal = 'ws://127.0.0.1:1/';
    launch.room.th19Rules = TH19_VERSUS_RULES;
  }
  assert.match(run(prepared.entry, launch), accepted);
  assert.match(run(prepared.entry, {...launch, seat:2}, true), /Invalid cooperative room parameter/);
  assert.match(run(prepared.entry, {...launch, room:{...launch.room, runtimeGeneration:'stale'}}, true),
    th19 ? /Invalid TH19 room generation/ :
      /requires the prepared Runtime generation|Room generation does not match this installation/);
  if (versus) {
    const observe = {...launch, spectator:true, seat:null,
      gameplay:'ws://127.0.0.1:1/?room=' + product + '-1234&run=2&spectator=' + launch.client};
    delete observe.signal;
    assert.match(run(prepared.entry, observe), accepted);
    if (th19) {
      for (const th19Rules of [TH19_VERSUS_RULES.slice(1), [1, ...TH19_VERSUS_RULES.slice(1)]])
        assert.match(run(prepared.entry, {...launch, room:{...launch.room, th19Rules}}, true),
          /Invalid TH19 (?:versus )?rules/);
    } else if (game === 'th03') {
      assert.match(run(prepared.entry, {...launch, room:{...launch.room, seats:[...launch.room.seats, {}]}}, true),
        /TH03 requires two players/);
    }
  } else {
    const automatic = rules.inputTiming?.measuredStartup === true;
    assert.match(run(prepared.entry, {...launch, spectator:true, seat:null,
      gameplay:'ws://127.0.0.1:1/?room=' + product + '-1234&run=2&spectator=' + launch.client,
      room:{...launch.room, seats:[...launch.room.seats,{loadout:Math.min(2, rules.loadouts.length - 1)}],
        challengeMode:true, challengeKeepBullets:!!rules.challengeKeepBullets, adonisMode:1,
        inputDelayAuto:automatic, inputDelay:automatic ? 0 : 2}}), accepted);
  }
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
// PC-98 also supports local play without a room. Exercise the actual
// network identity reader for the replacement executable in this case.
const rejected = pc98 ? invoke(join(wrong, build.entry), ['--room-generation']).stderr : run(join(wrong, build.entry));
await writeFile(join(output, 'different-entry.log'), rejected);
assert.match(rejected, /entry does not identify the running program/);
await writeFile(join(output, 'result.json'), JSON.stringify({port, target:build.target,
  entry:relative(output, prepared.entry), validPackageReachedSdl:videoFailure.test(valid),
  validRoomReachedArchive:callback || th19,
  cooperativeLaunchChecked:cooperative, versusLaunchChecked:versus,
  differentFileEntryRejected:true}, null, 2) + '\n');
console.log(`${port} | ${build.target} | prepared entry and different-file rejection passed`);
