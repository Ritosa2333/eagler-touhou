import {readFile, writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {nativeLaunchProfiles, sharedNativePrograms} from '../../common/contracts/native-launch.mjs';

const [source] = process.argv.slice(2);
if (!source) throw new Error('Usage: bun native/tools/generate-catalog.mjs <site-manifest.json> | --refresh-launch | --refresh-android');

// The installed release already owns its selected games, DATA, covers and room
// choices. Rebuild launch metadata even in a native-only checkout.
if (source === '--refresh-launch') {
  const file = new URL('../assets/game_catalog.json', import.meta.url);
  const catalog = JSON.parse(await readFile(file, 'utf8'));
  for (const {id, multiplayer, settings} of catalog) {
    const profiles = nativeLaunchProfiles(id, multiplayer);
    for (const key of ['nativeLaunch', 'desktopLaunch']) {
      if (profiles[key]) settings[key] = profiles[key];
      else delete settings[key];
    }
  }
  await writeFile(file, JSON.stringify(catalog, null, 2) + '\n');
} else if (source === '--refresh-android') {
  const file = new URL('../../common/android/assets/android-runtimes.json', import.meta.url);
  const catalog = JSON.parse(await readFile(file, 'utf8'));
  const programs = new Map(sharedNativePrograms.map(program => [program.target, program]));
  const runtimes = {};
  for (const [id, runtime] of Object.entries(catalog.runtimes)) {
    const program = programs.get(runtime.target);
    if (!program || program.game !== runtime.game || program.room !== runtime.room)
      throw new Error('Invalid Android program: ' + runtime.target);
    runtimes[id] = {...runtime, launch:program.launch};
  }
  if (!isDeepStrictEqual(catalog.runtimes, runtimes))
    await writeFile(file, JSON.stringify({...catalog, runtimes}, null, 2) + '\n');
} else {
  await import('./generate-site-catalog.mjs');
}
