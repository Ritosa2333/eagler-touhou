// The owner's files and installed runtimes are exercised through web-suite.mjs,
// tests/th12/check.mjs, tests/th13/gate.mjs and tests/th16/run.sh.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {discoverNodeTests} from '../../tools/testing/discovery.mjs';
import {nodeChecks, runPortTests} from '../../tools/ports/required-tests.mjs';
import {targets} from '../../tools/ports/inputs.mjs';
import * as th12 from '../th12/inputs.mjs';
import {checkout, webTarget} from './web-target.mjs';

const comparisons = {
  th09: [
    ['attack-queue', 'Round reset discards queued attacks even when the next update is frozen'],
    ['bullet-draw', 'Resetting bullets clears draw indices before the next update'],
    ['network-input', 'Network inputs wait for both players and preserve ordered frames under jitter'],
    ['replay-observers', 'TH09 records CPU decisions and snapshots hazards before the player clears them'],
  ],
  th11: [
    ['frame-statistics', 'frame windows count simulated ticks once'],
  ],
  th15: [
    ['anm-interpreter', 'Unknown animation instructions stop explicitly'],
    ['ecl-context', 'ECL expression overflow and unbound globals fail explicitly'],
  ],
  th17: [
    ['anm-interpreter', 'Unknown animation instructions stop explicitly'],
    ['anm-registry', 'recycled overflow nodes start with fresh VM state', 'bulk retirement removes cross-group children'],
  ],
};

const standalone = {
  ...Object.fromEntries(Object.entries(th12.standalone).map(([file, names]) => ['th12/' + file, names])),
  'gameplay/th128/bullets/cancellation-effects.test.mjs': [
    'Scene cancellation rejects unknown behaviors', 'one shared primary tail', 'a later primary animation',
    'Scene cancellation catches callback throws',
  ],
  'gameplay/th128/ecl/ecl-runtime.test.mjs': ['C++ ECL API with an exception-disabled'],
  'gameplay/th128/enemy/boss-wait.test.mjs': ['real412-driven boss wait'],
  'gameplay/th128/enemy/enemy-clamp.test.mjs': ['authored404 clamps after real movement'],
  'gameplay/th128/enemy/enemy-rules.test.mjs': ['bounded enemy C++ rules satisfy synthetic'],
  'gameplay/th128/freeze/freeze-rules.test.mjs': ['portable C++ freeze scalar fixture'],
  'render/th128/enemy-visuals.test.mjs': [
    'enemy ANM sidecar validates synthetic', 'enemy ANM RNG callback throws',
  ],
};

// Files mixing archive comparisons and independent TH16 cases stay in the source run.
const retail = new Set([
  ...[...th12.original].map(file => 'th12/' + file),
  ...[
    'anm-draw', 'anm-vm', 'archive', 'bomb', 'bullet', 'demo-replay', 'draw-long', 'draw', 'ending',
    'enemy', 'game-over', 'item', 'laser', 'menu', 'music', 'player', 'restart', 'runtime-regressions',
    'stage-all', 'stage-clear', 'stage-matrix', 'stage-run', 'stage', 'title-oracle',
  ].map(name => 'th16/harness/' + name + '.test.mjs'),
  ...[
    'anm-angular-interpolation', 'anm-draw-flags', 'anm-update-gate', 'appearance-bounds', 'boss-hud',
    'boss-ring', 'bullet-draw-rotation', 'bullet-visuals', 'draw-research', 'enemy-visuals', 'focus-indicator',
    'message-visuals', 'native-menu-background-integration', 'native-title-menu', 'perfect-hud',
    'performance/frozen-display', 'spell-visuals', 'transient-effects',
  ].map(name => 'render/th128/' + name + '.test.mjs'),
  ...['menu-ui-assets', 'stage-load-config', 'type6-loader'].map(name => 'resources/th128/' + name + '.test.mjs'),
  'runtime/th128/runtime.test.mjs',
  'netplay/th11/rollback/native-test.mjs', 'netplay/th11/rollback/world-rollback-test.mjs',
  'replay/th15/external-world-replay.test.mjs', 'replay/th15/world-bootstrap.test.mjs',
  'th09/web/oracle/archive.test.mjs', 'th15/web/test-suite.mjs',
]);

// The other gameplay probes use the extracted catalog, profiles or recorded runs.
const standaloneGameplay = new Set([
  'logic', 'enemy/spell-flags-prefix-equivalence', 'stage/terminal-carry', 'terminal-carry-frontend',
].map(name => 'gameplay/th128/' + name + '.test.mjs'));

export function sourcePlan(files) {
  const source = [], original = [], packaged = [];
  for (const file of files) {
    const [game, web, suite, name] = file.split('/');
    if (retail.has(file) ||
        (game === 'gameplay' && web === 'th128' && !standaloneGameplay.has(file)) ||
        (game === 'netplay' && web === 'th11' && suite === 'audio') ||
        (game === 'th15' && web === 'web' && suite === 'native') ||
        (Object.hasOwn(comparisons, game) && web === 'web' && suite === 'cpp')) original.push(file);
    else if (file === 'netplay/th15/web/module-test.mjs' || file === 'runtime/th128/runtime-publication.test.mjs' ||
        (game === 'th12' && th12.packaged.has(file.slice('th12/'.length))) ||
        (game === 'th13' && web === 'browser') ||
        file === 'th09/web/server/managed-storage.test.mjs' || file === 'th09/web/server/release.test.mjs' ||
        file === 'th17/web/adapter-browser.test.mjs' ||
        (web === 'web' && suite === 'sdl' && ['th15', 'th17'].includes(game) &&
        (name.endsWith('-browser.test.mjs') || name === 'application-upload-equivalence.test.mjs'))) packaged.push(file);
    else source.push(file);
  }
  return {source, original, packaged};
}

// Top-level TH12 tests already cover both checkouts. The nested tests load
// exactly one source tree and its matching artifacts through th12/port.mjs.
export function sourceRuns(files, original = []) {
  const root = [], perCheckout = [];
  for (const file of files) {
    const group = /^th12\/(browser|logic|mp)\//.test(file) ? perCheckout : root;
    group.push('tests/' + file);
  }
  const runs = root.length ? [{files: root}] : [];
  const nested = perCheckout.length ? [{files: perCheckout}] : [];
  for (const file of original) {
    if (!Object.hasOwn(standalone, file)) continue;
    const batch = {files: ['tests/' + file], names: standalone[file]};
    if (file.startsWith('th12/')) nested.push(batch);
    else runs.push(batch);
  }
  if (nested.length) for (const target of targets({game: 'th12'})) {
    for (const batch of nested) {
      const selected = batch.files.filter(file => target.variant === 'multiplayer' || !file.startsWith('tests/th12/mp/'));
      if (selected.length) runs.push({...batch, target, files: selected});
    }
  }
  return runs;
}

function check(files, names, env = process.env) {
  const {executable, args} = nodeChecks(files, names);
  execFileSync(executable, args, {cwd: checkout, env, stdio: 'inherit', windowsHide: true});
}

function compare(port) {
  const game = port.replace(/-mp$/, '');
  if (!Object.hasOwn(comparisons, game)) throw Error('Unknown comparison port ' + port);
  const {fixtures} = webTarget(game, port);
  const output = mkdtempSync(resolve(tmpdir(), port + '-comparison-'));
  const env = {...process.env, EAGLER_TEST_PORT: port, [game.toUpperCase() + '_CORE_TEST_OUTPUT']: output};
  delete env.TH11_CORE_TEST_FILE;
  try {
    execFileSync(process.execPath, ['tests/runtime/wasi-comparison.mjs', port],
      {cwd: checkout, env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true});
    const {sha256} = JSON.parse(readFileSync(resolve(output, 'game-core-test-build.json'), 'utf8'));
    console.log(port, sha256);
    for (const [file, ...names] of comparisons[game]) {
      check([resolve(fixtures, 'cpp', file + '.test.mjs')], names, env);
    }
  } finally {
    rmSync(output, {recursive: true, force: true});
  }
}

export function runSourceTests({source, original, packaged}) {
  console.log('Source files:', source.length, 'Original comparisons:', original.length, 'Installed runtimes:', packaged.length);
  for (const {target, files, names = []} of sourceRuns(source, original)) {
    if (target) runPortTests(target, files, ...names);
    else check(files, names);
  }
}

export function comparisonPorts(games) {
  const directories = Object.keys(comparisons).filter(id => games.includes(id)).flatMap(game =>
    targets({game}).map(({directory}) => directory.split('/').at(-1)));
  return [...new Set(directories)];
}

if (import.meta.main) {
  const ports = process.argv.slice(2);
  if (ports.length) {
    for (const port of ports) compare(port);
  } else {
    runSourceTests(sourcePlan(await discoverNodeTests(resolve(checkout, 'tests'))));
  }
}
