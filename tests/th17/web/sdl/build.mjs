import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {multiplayer, web} from '../target.mjs';

const {buildApplication} = await import(pathToFileURL(resolve(web, 'scripts/build-sdl-application.mjs')));
const file = name => resolve(import.meta.dirname, name);
const suite = process.argv.find(arg => arg.startsWith('--suite='))?.slice(8);
if (process.argv.includes('--room-benchmark')) {
  if (!multiplayer || suite) throw Error('Select th17-mp and omit --suite for the room benchmark');
  await buildApplication({
    browserRuntime: file('../../../netplay/th17/room-scenario.cpp'),
    dependencies: [file('../../../netplay/th17/TouchPredictionBudget.hpp')],
  });
} else {
  const moduleName = suite ?? 'application';
  const entries = {
    application: 'application-exports.cpp',
    audio: './audio-exports.cpp',
    stage: './stage-exports.cpp',
    title: './title-exports.cpp',
  };
  if (!Object.hasOwn(entries, moduleName)) throw Error('Unknown th17 SDL suite: ' + moduleName);
  await buildApplication({
    moduleName,
    sources: [file(entries[moduleName])],
    browserRuntime: !multiplayer && moduleName === 'application'
      ? file('../../../runtime/th17/sdl/single-player.cpp') : undefined,
  });
}
