// Public build. The full comparisons run with the owner's game files through
// web-suite.mjs or tests/th16/run.sh. Keep direct selections strict.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {discoverNodeTests} from '../../tools/testing/discovery.mjs';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';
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

// These files exclusively run with a retail archive or executable. Other
// TH16 files include self-contained samples, even when they also use DATA.
const retail = new Set([
  'anm-draw', 'anm-vm', 'archive', 'bomb', 'bullet', 'demo-replay', 'draw-long', 'draw', 'ending',
  'enemy', 'game-over', 'item', 'laser', 'menu', 'music', 'player', 'restart', 'runtime-regressions',
  'stage-all', 'stage-clear', 'stage-matrix', 'stage-run', 'stage', 'title-oracle',
].map(name => 'th16/' + name + '.test.mjs'));

export function sourcePlan(files) {
  const source = [], original = [], packaged = [];
  for (const file of files) {
    const [game, web, suite, name] = file.split('/');
    if (retail.has(file) || file === 'th09/web/oracle/archive.test.mjs' || file === 'th15/web/test-suite.mjs' ||
        (Object.hasOwn(comparisons, game) && web === 'web' && suite === 'cpp')) original.push(file);
    else if (file === 'th09/web/server/managed-storage.test.mjs' || file === 'th09/web/server/release.test.mjs' ||
        file === 'th17/web/adapter-browser.test.mjs' ||
        (web === 'web' && suite === 'sdl' && ['th15', 'th17'].includes(game) &&
        (name.endsWith('-browser.test.mjs') || name === 'application-upload-equivalence.test.mjs'))) packaged.push(file);
    else source.push(file);
  }
  return {source, original, packaged};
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

if (import.meta.main) {
  const ports = process.argv.slice(2);
  if (ports.length) {
    for (const port of ports) compare(port);
  } else {
    const files = await discoverNodeTests(resolve(checkout, 'tests'));
    const {source, original, packaged} = sourcePlan(files);
    console.log('Source files:', source.length, 'Original comparisons:', original.length, 'Packaged browser:', packaged.length);
    check(source.map(file => 'tests/' + file));
  }
}
