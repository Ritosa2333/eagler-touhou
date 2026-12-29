import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';
import {fixtures} from './inputs.mjs';
import {multiplayer, root, testFile} from './port.mjs';

const suite = process.argv[2] ?? 'all';
const matches = (dir, pattern = /\.test\.mjs$/) =>
  readdirSync(testFile(dir)).filter(file => pattern.test(file)).map(file => testFile(dir + '/' + file));
const browser = names => names.split(' ').map(name => testFile('browser/' + name + '.test.mjs'));
const host = [...matches('.', /^sdl.*\.test\.mjs$/), testFile('managed-adapter.test.mjs'),
  testFile('legacy-browser.test.mjs'), ...(multiplayer ? [testFile('room.test.mjs')] : [])];
const suites = {
  fixtures: () => Object.values(fixtures).flat().map(testFile),
  sdl: () => [...host, ...matches('browser', /^sdl-.*\.test\.mjs$/),
    ...(multiplayer ? matches('mp', /^(sdl-|multiplayer-(restart-safety|replay-stage|timing)\.)/) : [])],
  renderer: () => browser('renderer-batching renderer-layering stage-surface-pipeline native-quad camera-presentation draw-scheduler ascii-presentation spell-presentation ufo-presentation presentation-binary presentation-continuity presentation-cadence settled-animation transition-performance'),
  portable: () => [
    ...browser('comparator preview-input replay-speed shell music spell-presentation ufo-presentation ascii-presentation draw-scheduler renderer-layering native-render-schedule camera-presentation native-quad'),
    ...['ecl-behavior','replay-startup','camera-effects','camera-pulse','ecl-camera-pulse'].map(name => testFile('logic/' + name + '.test.mjs')),
  ],
  all: () => [...host, ...matches('browser'), ...matches('logic'), ...(multiplayer ? matches('mp') : [])],
};
if (!Object.hasOwn(suites, suite)) throw Error('Choose sdl, renderer, portable, fixtures, or all');
function run(args) {
  const result = spawnSync(process.execPath, args, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
if (suite === 'portable' || suite === 'all') run([testFile('build/active-player.mjs')]);
if (suite === 'all') for (const file of matches('build', /^build-.*\.mjs$/)) run([file]);
if (suite === 'fixtures') {
  for (const build of Object.keys(fixtures)) run([testFile(build)]);
  run(nodeChecks(suites.fixtures()).args);
} else run(['--test', '--test-concurrency=1', ...suites[suite]()]);
